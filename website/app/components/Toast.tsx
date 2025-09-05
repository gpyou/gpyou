"use client";

import { useEffect } from "react";

interface ToastProps {
  message: string;
  variant?: "error" | "success";
  onDismiss?: () => void;
}

export default function Toast({ message, variant = "error", onDismiss }: ToastProps) {
  useEffect(() => {
    const t = setTimeout(() => onDismiss && onDismiss(), 5000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  const color = variant === "error" ? "bg-red-600" : "bg-emerald-600";

  if (!message) return null;

  return (
    <div className={`fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-sm text-white shadow ${color}`}>
      {message}
    </div>
  );
}

