"use client";

import { useState, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "destructive";
  icon?: ReactNode;
  onConfirm: () => void | boolean | Promise<void | boolean>;
};

export function ConfirmDialog({ open, onOpenChange, title, description, confirmText = "Confirm", cancelText = "Cancel", variant = "default", icon, onConfirm }: Props) {
  const [loading, setLoading] = useState(false);
  async function confirm() {
    if (loading) return;
    setLoading(true);
    try { const result = await onConfirm(); if (result !== false) onOpenChange(false); }
    finally { setLoading(false); }
  }
  return <AlertDialog open={open} onOpenChange={next => { if (!loading) onOpenChange(next); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle className={icon ? "flex items-center gap-2" : undefined}>
          {icon && <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-rose-700">{icon}</span>}
          {title}
        </AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={loading}>{cancelText}</AlertDialogCancel>
        <AlertDialogAction disabled={loading} onClick={event => { event.preventDefault(); void confirm(); }} className={variant === "destructive" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}>
          {loading ? "Working…" : confirmText}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
