import type { ComponentProps } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A way back to somewhere: a real button with a left chevron, never a bare text link. Label says where it goes. */
export function BackButton({ to, children, variant = "ghost", className = "justify-self-start", ...rest }: Omit<ComponentProps<typeof Button>, "asChild"> & { to: string }) {
  return (
    <Button variant={variant} className={className} asChild {...rest}>
      <Link to={to}><ChevronLeft aria-hidden="true" size={18} className="-ms-1" />{children}</Link>
    </Button>
  );
}
