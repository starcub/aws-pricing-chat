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
          <h2>💡 Why I Built This</h2>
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
            Always verify estimates in the official{' '}
            <a href="https://calculator.aws" target="_blank" rel="noopener noreferrer">
              AWS Pricing Calculator
            </a>{' '}before making architectural decisions.
          </p>
        </section>

        <section>
          <h2>📧 Contact</h2>
          <p>
            Questions, feedback, or feature requests? I'd love to hear from you.
          </p>
          <p>
            Please contact <a href="mailto:hello@awsquote.com">hello@awsquote.com</a>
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
