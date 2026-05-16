export function LoadingIndicator() {
  return (
    <div className="loading-indicator" aria-label="Loading" aria-live="polite">
      <span className="loading-indicator__dot" />
      <span className="loading-indicator__dot" />
      <span className="loading-indicator__dot" />
    </div>
  );
}
