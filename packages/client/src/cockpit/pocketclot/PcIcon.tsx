import { type PcIconName, pcIconPaths } from "./icons";

interface PcIconProps {
  name: PcIconName;
  size?: number | string;
  title?: string;
}

export function PcIcon({ name, size = "var(--pc-ic-md)", title }: PcIconProps) {
  return (
    <svg
      aria-hidden={title ? undefined : true}
      aria-label={title}
      role="img"
      viewBox="0 -960 960 960"
      style={{ height: size, width: size }}
    >
      {title && <title>{title}</title>}
      <path d={pcIconPaths[name]} fill="currentColor" />
    </svg>
  );
}
