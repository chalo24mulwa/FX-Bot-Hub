"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function AddToCartButton({
  productId,
  label = "Add to cart",
  className,
  size,
}: {
  productId: string;
  label?: string;
  /** Styling only (e.g. the product page's green "Free Download" / "Download it" buttons); behaviour is unchanged. */
  className?: string;
  size?: "default" | "sm" | "lg";
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [added, setAdded] = useState(false);

  function handleClick() {
    startTransition(async () => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId }),
      });

      if (res.status === 401) {
        router.push("/auth/sign-in");
        return;
      }
      if (!res.ok) return;

      setAdded(true);
      router.push("/cart");
    });
  }

  return (
    <Button onClick={handleClick} disabled={isPending || added} className={className} size={size}>
      {isPending ? "Adding…" : added ? "Added" : label}
    </Button>
  );
}
