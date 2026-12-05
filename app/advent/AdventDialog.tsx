"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import s from "./advent.module.css";

export default function AdventDialog({ title, subtitle, children, onClose }: { title: string; subtitle?: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  return (
    <dialog ref={ref} className={`${s.dialog} ${s.scope}`} aria-labelledby="advent-dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={s.dialogInner}>
        <div className={s.sheetHandle} aria-hidden />
        <header className={s.dialogHeader}><div><p className={s.eyebrow}>KİÇİK BİR SÜRPRİZ</p><h2 id="advent-dialog-title">{title}</h2>{subtitle && <p className={s.muted}>{subtitle}</p>}</div><button className={s.iconButton} onClick={onClose} aria-label="Pəncərəni bağla"><X size={20} /></button></header>
        {children}
      </div>
    </dialog>
  );
}
