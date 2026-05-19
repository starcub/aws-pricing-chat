import { Link } from 'react-router-dom';

function About() {
  return (
    <div className="how-it-works">
      <header className="how-it-works__header">
        <Link to="/" className="how-it-works__back">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M10.5 3L6 8l4.5 5 1-1L8 8l3.5-4z" />
          </svg>
          Back to Chat
        </Link>
        <h1>About</h1>
      </header>

      <main className="how-it-works__content">
        <section>
          <h2>🎯 Our Mission</h2>
          <p>
            AWS Pricing Chat makes cloud cost estimation accessible to everyone.
            We believe understanding AWS costs shouldn't require navigating complex
            pricing pages or being a cloud economics expert.
          </p>
        </section>

        <section>
          <h2>💡 Why We Built This</h2>
          <p>
            AWS offers over 200 services with pricing that varies by region, instance type,
            storage options, and usage patterns. Traditional pricing calculators are powerful
            but require you to know exactly what you're looking for.
          </p>
          <p>
            With AWS Pricing Chat, you can describe your architecture in natural language,
            upload existing documentation, or ask open-ended questions — the AI helps you
            navigate the complexity and get answers quickly.
          </p>
        </section>

        <section>
          <h2>⚖️ Accuracy Disclaimer</h2>
          <p>
            While we use live AWS pricing data, estimates are for planning purposes only.
            Actual costs depend on:
          </p>
          <ul>
            <li>Real-world usage patterns and traffic</li>
            <li>Data transfer between services and regions</li>
            <li>Reserved Instance or Savings Plan commitments</li>
            <li>Free tier eligibility</li>
            <li>Promotional credits</li>
          </ul>
          <p>
            Always verify estimates in the official 
            <a href="https://calculator.aws" target="_blank" rel="noopener noreferrer">
              AWS Pricing Calculator
            </a> before making architectural decisions.
          </p>
        </section>

        <section>
          <h2>🔗 Links</h2>
          <ul className="about__links">
            <li>
              <a href="https://aws.amazon.com/pricing/" target="_blank" rel="noopener noreferrer">
                AWS Pricing Overview
              </a>
            </li>
            <li>
              <a href="https://calculator.aws" target="_blank" rel="noopener noreferrer">
                AWS Pricing Calculator
              </a>
            </li>
            <li>
              <a href="https://aws.amazon.com/blogs/aws/" target="_blank" rel="noopener noreferrer">
                AWS Blog
              </a>
            </li>
          </ul>
        </section>

        <section>
          <h2>📧 Contact</h2>
          <p>
            Questions, feedback, or feature requests? We'd love to hear from you.
          </p>
          <p>
            This is an independent project. For official AWS support, please visit
            <a href="https://aws.amazon.com/support/" target="_blank" rel="noopener noreferrer">
              AWS Support
            </a>.
          </p>
        </section>
      </main>

      <footer className="how-it-works__footer">
        <Link to="/" className="how-it-works__cta">
          Start Estimating →
        </Link>
      </footer>
    </div>
  );
}

export default About;
