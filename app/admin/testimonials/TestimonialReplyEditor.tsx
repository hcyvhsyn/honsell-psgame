"use client";

import { useRef, useState } from "react";
import { Check, ImagePlus, Loader2, Reply, X } from "lucide-react";
import { uploadAdminImage } from "@/lib/uploadImageClient";

/**
 * "Honsell cavabı" — müştəri rəyinə rəsmi cavab (mətn ≤1000 + istəyə görə şəkil).
 * Ana səhifədəki rəy kartında və /reyler-də rəyin altında görünür. Boş mətn + şəkilsiz saxlamaq cavabı silir.
 * API: POST /api/admin/testimonials/[id]/reply, şəkil: /api/admin/testimonials/reply-image.
 */
export default function TestimonialReplyEditor({
  testimonialId,
  initialReply,
  initialImageUrl,
  isActive,
}: {
  testimonialId: string;
  initialReply: string | null;
  initialImageUrl: string | null;
  isActive: boolean;
}) {
  const [reply, setReply] = useState(initialReply ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(initialImageUrl);
  const [published, setPublished] = useState(Boolean(initialReply || initialImageUrl));
  const [open, setOpen] = useState(Boolean(initialReply || initialImageUrl));
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const res = await uploadAdminImage("/api/admin/testimonials/reply-image", file);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setImageUrl(res.url);
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/testimonials/${testimonialId}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reply, imageUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Yadda saxlanmadı.");
        return;
      }
      setPublished(Boolean(data.adminReply || data.adminReplyImageUrl));
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch {
      setError("Şəbəkə xətası.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/5 px-2.5 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-500/10 dark:text-violet-200"
      >
        <Reply className="h-3.5 w-3.5" /> Cavab yaz
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-violet-500/20 bg-violet-500/10 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-200">
        <Reply className="h-3.5 w-3.5" />
        Honsell cavabı
        {published && (
          <span className="font-normal text-violet-500/80 dark:text-violet-300/70">
            · {isActive ? "dərc olunub" : "rəy təsdiqlənəndə görünəcək"}
          </span>
        )}
      </div>
      <textarea
        rows={2}
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        maxLength={1000}
        placeholder="Müştəriyə cavab yaz…"
        className="w-full resize-none rounded-md border border-admin-line bg-admin-card px-3 py-2 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20 dark:text-zinc-100 dark:placeholder:text-zinc-500"
      />

      {imageUrl && (
        <div className="mt-2 inline-flex items-start gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt="Cavab şəkli" className="h-20 w-20 rounded-md border border-admin-line object-cover" />
          <button
            type="button"
            onClick={() => setImageUrl(null)}
            className="rounded-full bg-admin-chip p-1 text-zinc-600 transition hover:bg-admin-chip2 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
            aria-label="Şəkli sil"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{error}</p>}

      <div className="mt-2 flex items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={onPickImage}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-1 rounded-lg border border-admin-line bg-admin-chip px-2 py-1 text-xs text-zinc-700 transition hover:bg-admin-chip2 disabled:opacity-60 dark:text-zinc-300"
        >
          {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImagePlus className="h-3 w-3" />}
          {imageUrl ? "Şəkli dəyiş" : "Şəkil əlavə et"}
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving || uploading}
          className="ml-auto inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : saved ? <Check className="h-3 w-3" /> : null}
          {saved ? "Saxlanıldı" : "Cavabı yadda saxla"}
        </button>
      </div>
    </div>
  );
}
