import { ArcheryTargetSvg } from "@/components/loader/archery-target-svg";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
  isHeaderSlot?: boolean;
  visible?: boolean;
  idPrefix?: string;
  size?: "default" | "lg";
}

export function BrandMark({
  isHeaderSlot = false,
  visible = true,
  idPrefix = "brand-mark",
  size = "default",
}: BrandMarkProps) {
  const isLg = size === "lg";
  return (
    <span
      data-testid={isHeaderSlot ? "brand-target-slot" : undefined}
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center",
        isLg ? "size-13" : "size-9",
        !visible && "opacity-0"
      )}
    >
      {/* Scaled so the 242-unit target circle + arrow tail matches the docked header slot cleanly */}
      <ArcheryTargetSvg
        idPrefix={idPrefix}
        hasStruck
        boardScale={0.55}
        className={cn(
          "max-w-none shrink-0 drop-shadow-[0_4px_10px_rgba(15,8,26,0.24)]",
          isLg ? "size-[129px]" : "size-[89px]"
        )}
      />
    </span>
  );
}
