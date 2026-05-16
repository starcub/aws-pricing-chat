# Infrastructure — awsquote.com

CloudFormation template deploying the full AWS Pricing Chat stack in **ap-southeast-2**.

```
awsquote.com          → CloudFront → S3 (frontend static assets)
www.awsquote.com      → CloudFront → S3
api.awsquote.com      → ALB → ECS Fargate (backend, port 3001)
```

---

## Prerequisites

| What | Notes |
|------|-------|
| Cloudflare account managing `awsquote.com` | DNS records added manually after deploy |
| ACM certificate for `awsquote.com` + `www.awsquote.com` | **Must be in us-east-1** (CloudFront requirement) — validated via Cloudflare DNS |
| ACM certificate for `api.awsquote.com` | Must be in ap-southeast-2 — validated via Cloudflare DNS |
| ECR repository for the backend image | See step 2 below |
| AWS CLI configured for ap-southeast-2 | `aws configure` |

### Issuing ACM certificates via Cloudflare DNS validation

ACM will give you a CNAME record to add for each certificate. Add it in Cloudflare
(proxy **off** / grey cloud) and ACM will validate within a few minutes.

```bash
# Request the CloudFront certificate (must be us-east-1)
aws acm request-certificate \
  --domain-name awsquote.com \
  --subject-alternative-names www.awsquote.com \
  --validation-method DNS \
  --region us-east-1

# Request the ALB certificate (ap-southeast-2)
aws acm request-certificate \
  --domain-name api.awsquote.com \
  --validation-method DNS \
  --region ap-southeast-2
```

Then run `aws acm describe-certificate --certificate-arn <ARN> --region <REGION>`
to get the CNAME name/value to add in Cloudflare.

---

## Step 1 — Build & push the backend image

Run from the repo root:

```bash
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
REGION=ap-southeast-2
REPO=aws-pricing-chat-backend
IMAGE_URI=$ACCOUNT_ID.dkr.ecr.$REGION.amazonaws.com/$REPO:latest

# Create ECR repo (first time only)
aws ecr create-repository --repository-name $REPO --region $REGION

# Authenticate Docker to ECR
aws ecr get-login-password --region $REGION \
  | docker login --username AWS --password-stdin $ACCOUNT_ID.dkr.ecr.$REGION.amazonaws.com

# Build from repo root (Dockerfile references aws-pricing-chat/ subfolder)
docker build -f infra/Dockerfile.backend -t $IMAGE_URI .

# Push
docker push $IMAGE_URI

echo "Image URI: $IMAGE_URI"
```

---

## Step 2 — Deploy the CloudFormation stack

```bash
aws cloudformation deploy \
  --stack-name aws-pricing-chat \
  --template-file infra/cloudformation.yaml \
  --region ap-southeast-2 \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    SenseNovaApiKey="sk-your-key-here" \
    BackendImageUri="$IMAGE_URI" \
    CloudFrontCertificateArn="arn:aws:acm:us-east-1:ACCOUNT:certificate/XXXX" \
    AlbCertificateArn="arn:aws:acm:ap-southeast-2:ACCOUNT:certificate/YYYY"
```

> **Tip:** The `SenseNovaApiKey` is stored in SSM Parameter Store as a plain string by
> CloudFormation (CFN doesn't support SecureString natively). After the first deploy,
> convert it to a SecureString manually:
> ```bash
> aws ssm put-parameter \
>   --name /aws-pricing-chat/SENSENOVA_API_KEY \
>   --value "sk-your-key-here" \
>   --type SecureString \
>   --overwrite \
>   --region ap-southeast-2
> ```

## Step 3 — Add DNS records in Cloudflare

After the stack deploys, grab the two values from the Outputs tab in the
CloudFormation console (or via CLI):

```bash
aws cloudformation describe-stacks \
  --stack-name aws-pricing-chat \
  --region ap-southeast-2 \
  --query "Stacks[0].Outputs"
```

Then add these records in Cloudflare:

| Name | Type | Target | Proxy |
|------|------|--------|-------|
| `awsquote.com` | CNAME | `CloudflareCnameApex` output value | **ON** (orange cloud) |
| `www.awsquote.com` | CNAME | `CloudflareCnameApex` output value | **ON** (orange cloud) |
| `api.awsquote.com` | CNAME | `CloudflareCnameApi` output value | **OFF** (grey cloud) |

> **Important:** `api.awsquote.com` must be **DNS-only (grey cloud)**. If Cloudflare
> proxies the ALB, it will present its own TLS certificate instead of your ACM cert,
> breaking the connection. CloudFront records can be proxied because Cloudflare and
> CloudFront both handle TLS termination gracefully.

---

## Step 4 — Build & deploy the frontend

```bash
BUCKET=$(aws cloudformation describe-stacks \
  --stack-name aws-pricing-chat \
  --region ap-southeast-2 \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendBucketName'].OutputValue" \
  --output text)

CF_ID=$(aws cloudformation describe-stacks \
  --stack-name aws-pricing-chat \
  --region ap-southeast-2 \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontDistributionId'].OutputValue" \
  --output text)

# Build frontend pointing at the production API
cd aws-pricing-chat/frontend
VITE_API_BASE_URL=https://api.awsquote.com npm run build

# Sync to S3
aws s3 sync dist/ s3://$BUCKET/ --delete --region ap-southeast-2

# Invalidate CloudFront cache
aws cloudfront create-invalidation --distribution-id $CF_ID --paths "/*"
```

---

## Architecture notes

### ECS Fargate sizing
The minimum Fargate size is 0.25 vCPU / 512 MB, but the backend spawns two MCP
child processes (`npx sample-aws-pricing-calculator-mcp` and `uvx awslabs.aws-pricing-mcp-server`)
at startup. The task definition uses **0.5 vCPU / 1 GB** — the smallest practical
size for this workload. Scale up if you see OOM errors in CloudWatch.

### MCP child processes & outbound internet
The ECS tasks run in private subnets and reach the internet via a NAT Gateway.
This is required so `npx` and `uvx` can download the MCP server packages on first
run. The Dockerfile pre-warms the npx cache at build time to reduce cold-start time.

### DNS (Cloudflare)
DNS is managed entirely in Cloudflare — there are no Route 53 resources in this stack.
After deploying, add CNAME records pointing at the CloudFront domain (proxy on) and
the ALB DNS name (proxy off / DNS-only). See Step 3 above for the exact values and
the proxy setting rationale.

### CORS
The backend's `FRONTEND_ORIGIN` env var is set to `https://awsquote.com` in the
task definition. If you add additional origins, update the environment variable
and redeploy the ECS service.

### Secrets
`SENSENOVA_API_KEY` is injected from SSM Parameter Store at task startup via the
ECS `secrets` mechanism — it never appears in the task definition in plaintext.

### Logs
- Backend container logs → CloudWatch `/ecs/aws-pricing-chat-backend` (30-day retention)
- ALB access logs → S3 `awsquote-logs-{account}/alb/` (90-day lifecycle)
- CloudFront access logs → S3 `awsquote-logs-{account}/cloudfront/` (90-day lifecycle)

---

## Updating the backend

```bash
# Rebuild and push a new image tag
docker build -f infra/Dockerfile.backend -t $IMAGE_URI .
docker push $IMAGE_URI

# Force a new ECS deployment
aws ecs update-service \
  --cluster aws-pricing-chat \
  --service aws-pricing-chat-backend \
  --force-new-deployment \
  --region ap-southeast-2
```

## Teardown

```bash
# Empty the S3 buckets first (CloudFormation can't delete non-empty buckets)
aws s3 rm s3://$BUCKET --recursive
aws s3 rm s3://awsquote-logs-$ACCOUNT_ID --recursive

aws cloudformation delete-stack \
  --stack-name aws-pricing-chat \
  --region ap-southeast-2
```
