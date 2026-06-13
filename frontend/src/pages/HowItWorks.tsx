import { Link } from 'react-router-dom';

function HowItWorks() {
  return (
    <div className="how-it-works">
      <header className="how-it-works__header">
        <Link to="/" className="how-it-works__back">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M10.5 3L6 8l4.5 5 1-1L8 8l3.5-4z" />
          </svg>
          Back to Chat
        </Link>
        <h1>How It Works</h1>
      </header>

      <main className="how-it-works__content">
        <section>
          <h2>💬 Natural Language Pricing</h2>
          <p>
            Describe your AWS architecture in plain English and get instant pricing estimates.
            No need to navigate complex pricing pages or calculate costs manually.
          </p>
          <div className="how-it-works__example">
            <strong>Try saying:</strong>
            <ul>
              <li>"What's the cost for 5 t3.medium EC2 instances in us-east-1?"</li>
              <li>"Create an estimate for a serverless API with Lambda and API Gateway"</li>
              <li>"Compare RDS PostgreSQL pricing between Sydney and Singapore"</li>
            </ul>
          </div>
        </section>

        <section>
          <h2>📎 File Attachments</h2>
          <p>
            Upload architecture diagrams, spreadsheets, or any documentation.
            The AI can extract AWS resources from your files and generate estimates.
          </p>
          <div className="how-it-works__example">
            <strong>Supported formats:</strong>
            <ul>
              <li>Architecture diagrams (PNG, SVG, etc.)</li>
              <li>Excel/CSV spreadsheets</li>
              <li>JSON/YAML configurations</li>
              <li>CloudFormation/Terraform files</li>
            </ul>
          </div>
        </section>

        <section>
          <h2>🤖 Powered by AI + Live AWS Data</h2>
          <p>
            The assistant uses Claude (via Amazon Bedrock) combined with MCP
            (Model Context Protocol) servers that call the official AWS Pricing API
            to provide accurate, up-to-date pricing.
          </p>
          <div className="how-it-works__architecture">
            <div className="how-it-works__flow">
              <div className="how-it-works__node how-it-works__node--user">
                <span>Your Request</span>
                <small>Natural language or files</small>
              </div>
              <div className="how-it-works__arrow">→</div>
              <div className="how-it-works__node how-it-works__node--claude">
                <span>LLM</span>
                <small>Understands & plans</small>
              </div>
              <div className="how-it-works__arrow">→</div>
              <div className="how-it-works__mcp-group">
                <div className="how-it-works__node how-it-works__node--mcp">
                  <span>AWS Pricing MCP Server</span>
                  <small>Real-time pricing data</small>
                </div>
                <div className="how-it-works__mcp-divider" />
                <div className="how-it-works__node how-it-works__node--mcp">
                  <span>AWS Pricing Calculator MCP Server</span>
                  <small>Shareable estimates</small>
                </div>
              </div>
              <div className="how-it-works__arrow">→</div>
              <div className="how-it-works__node how-it-works__node--result">
                <span>Your Estimate</span>
                <small>Accurate & detailed</small>
              </div>
            </div>
          </div>
        </section>

        <section>
          <h2>📊 What You Get</h2>
          <div className="how-it-works__features">
            <div className="how-it-works__feature">
              <span className="how-it-works__feature-icon">💰</span>
              <h3>Accurate Estimates</h3>
              <p>Real-time pricing from AWS, not outdated spreadsheets.</p>
            </div>
            <div className="how-it-works__feature">
              <span className="how-it-works__feature-icon">🌍</span>
              <h3>Multi-Region</h3>
              <p>Compare costs across all AWS regions instantly.</p>
            </div>
            <div className="how-it-works__feature">
              <span className="how-it-works__feature-icon">📋</span>
              <h3>Detailed Breakdown</h3>
              <p>See per-service costs with explanations.</p>
            </div>
            <div className="how-it-works__feature">
              <span className="how-it-works__feature-icon">⚡</span>
              <h3>Instant Results</h3>
              <p>No clicking through pricing calculators.</p>
            </div>
            <div className="how-it-works__feature">
              <span className="how-it-works__feature-icon">🆓</span>
              <h3>Flexible &amp; Free</h3>
              <p>Completely free to use, or bring your own Bedrock API key to power it with Claude Sonnet.</p>
            </div>
            <div className="how-it-works__feature">
              <span className="how-it-works__feature-icon">🔗</span>
              <h3>Official Calculator Link</h3>
              <p>Generates a shareable AWS Pricing Calculator link so you can review, tweak, and share your estimate.</p>
            </div>
          </div>
        </section>

        <section>
          <h2>🔒 Privacy & Data</h2>
          <p>
            Your conversations are processed securely. Files and messages are not stored
            permanently, each session is ephemeral and cleared when you start a new chat.
            Pricing queries are made via MCP servers that call AWS's public pricing API.
          </p>
        </section>

      </main>

      <footer className="how-it-works__footer">
        <Link to="/" className="how-it-works__cta">
          Start Estimating →
        </Link>
        <p className="how-it-works__attribution">Built with ❤️ by <a href="https://www.linkedin.com/in/shawnjiang/" target="_blank" rel="noopener noreferrer">Shawn Jiang</a></p>
        <p className="how-it-works__build-info">
          v{__BUILD_VERSION__} &middot; {new Date(__BUILD_TIME__).toLocaleString()}
        </p>
      </footer>
    </div>
  );
}

export default HowItWorks;
