"use client";

import { Switch as SwitchPrimitives } from "@base-ui/react/switch";

import { cn } from "@/lib/utils";

export interface SwitchProps extends SwitchPrimitives.Root.Props {
  className?: string;
  thumbClassName?: string;
}

function Switch({ className, thumbClassName, ...props }: SwitchProps) {
  return (
    <SwitchPrimitives.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-[1.375rem] w-10 shrink-0 cursor-pointer items-center rounded-full border border-transparent outline-none transition-colors",
        "bg-muted data-checked:bg-primary",
        "disabled:cursor-not-allowed disabled:opacity-40",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitives.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block size-[1.0625rem] translate-x-0.5 rounded-full bg-background shadow-sm ring-1 ring-border transition-transform duration-150",
          "data-checked:translate-x-[1.4375rem] data-checked:bg-primary-foreground data-checked:ring-primary-foreground/20",
          thumbClassName,
        )}
      />
    </SwitchPrimitives.Root>
  );
}

export { Switch };
