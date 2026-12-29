import brandStyles from "./BrandWordmark.module.css";

export function BrandWordmark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`${brandStyles.brandWordmark} ${className}`.trim()}
      data-brand-wordmark
    >
      Matrix
    </span>
  );
}
