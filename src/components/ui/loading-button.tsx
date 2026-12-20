import type { ComponentProps } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

type LoadingButtonProps = ComponentProps<typeof Button> & {
  loading: boolean
  loadingLabel: string
}

export function LoadingButton({ loading, loadingLabel, disabled, className, children, ...props }: LoadingButtonProps) {
  return (
    <Button
      {...props}
      disabled={disabled || loading}
      aria-busy={loading}
      aria-label={loading ? loadingLabel : props["aria-label"]}
      className={cn("relative aria-busy:opacity-100", className)}
    >
      <span aria-hidden={loading} className={cn("inline-flex items-center gap-1.5 transition-opacity duration-150 motion-reduce:transition-none", loading ? "opacity-0" : "opacity-100")}>
        {children}
      </span>
      <span aria-hidden className={cn("pointer-events-none absolute inset-0 grid place-items-center transition-opacity duration-150 motion-reduce:transition-none", loading ? "opacity-100" : "opacity-0")}>
        <Spinner className={cn("size-5", !loading && "animate-none")} />
      </span>
    </Button>
  )
}
