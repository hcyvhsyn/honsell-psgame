"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Edit2,
  Eye,
  EyeOff,
  Film,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { uploadAdminImage, uploadAdminVideo } from "@/lib/uploadImageClient";
import { detectVideoCodec } from "@/lib/videoCodec";
import { captureVideoPoster } from "@/lib/videoPoster";
import { useDialog } from "@/lib/dialogs";
import {
  HELP_ACTIONS,
  HELP_CATEGORIES,
  HELP_DEVICES,
  HELP_KINDS,
  HELP_SERVICES,
  parseSteps,
  serviceLabel,
  youTubeId,
  type HelpService,
} from "@/lib/help/shared";

type Article = {
  id: string;
  slug: string;
  service: string;
  devices: string[];
  kinds: string[];
  category: string;
  title: string;
  screenText: string | null;
  screenshotUrl: string | null;
  videoUrl: string | null;
  videoPosterUrl: string | null;
  steps: string[];
  action: string | null;
  needsSupport: boolean;
  isActive: boolean;
  sortOrder: number;
  views: number;
  solvedCount: number;
  unsolvedCount: number;
};

type Form = {
  service: string;
  category: string;
  title: string;
  screenText: string;
  devices: string[];
  kinds: string[];
  stepsText: string;
  shortcut: string;
  needsSupport: boolean;
  screenshotUrl: string;
  videoUrl: string;
  videoPosterUrl: string;
  isActive: boolean;
  sortOrder: number;
};

const field =
  "mt-1 w-full rounded border border-admin-line bg-admin-card px-3 py-2 text-zinc-900 focus:border-violet-500 focus:outline-none";

function emptyForm(service: string): Form {
  return {
    service,
    category: "CODE",
    title: "",
    screenText: "",
    devices: [],
    kinds: [],
    stepsText: "",
    shortcut: "",
    needsSupport: false,
    screenshotUrl: "",
    videoUrl: "",
    videoPosterUrl: "",
    isActive: true,
    sortOrder: 0,
  };
}

function toggle(list: string[], v: string): string[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export default function HelpArticlesAdminClient() {
  const dialog = useDialog();
  const [items, setItems] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [service, setService] = useState<string>("ALL");
  const [editingId, setEditingId] = useState<string | "NEW" | null>(null);
  const [form, setForm] = useState<Form>(emptyForm("netflix"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<null | "image" | "video">(null);
  const [videoPct, setVideoPct] = useState(0);
  const [seeding, setSeeding] = useState(false);
  const imgRef = useRef<HTMLInputElement>(null);
  const vidRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/help-articles", { cache: "no-store" });
    if (res.ok) setItems(((await res.json()) as { items: Article[] }).items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () => (service === "ALL" ? items : items.filter((a) => a.service === service)),
    [items, service],
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of items) m.set(a.service, (m.get(a.service) ?? 0) + 1);
    return m;
  }, [items]);

  function openNew() {
    setError(null);
    setEditingId("NEW");
    const f = emptyForm(service === "ALL" ? "netflix" : service);
    f.sortOrder = (visible.at(-1)?.sortOrder ?? 0) + 10;
    setForm(f);
  }

  function openEdit(a: Article) {
    setError(null);
    setEditingId(a.id);
    setForm({
      service: a.service,
      category: a.category,
      title: a.title,
      screenText: a.screenText ?? "",
      devices: a.devices,
      kinds: a.kinds,
      stepsText: a.steps.join("\n"),
      shortcut: a.action ?? "",
      needsSupport: a.needsSupport,
      screenshotUrl: a.screenshotUrl ?? "",
      videoUrl: a.videoUrl ?? "",
      videoPosterUrl: a.videoPosterUrl ?? "",
      isActive: a.isActive,
      sortOrder: a.sortOrder,
    });
  }

  async function pickImage(file: File | undefined, target: "screenshotUrl" | "videoPosterUrl") {
    if (!file) return;
    setUploading("image");
    setError(null);
    const res = await uploadAdminImage("/api/admin/help-articles/image-upload", file);
    setUploading(null);
    if (!res.ok) return setError(res.error);
    setForm((f) => ({ ...f, [target]: res.url }));
  }

  async function pickVideo(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!["video/mp4", "video/webm"].includes(file.type)) {
      return setError("Yalnız MP4 və ya WEBM. iPhone-da: Parametrlər → Kamera → Formatlar → «Ən uyğun» (Most Compatible) seç.");
    }
    // HEVC (H.265) Chrome/Android-də oynamır — Reels admini ilə eyni yoxlama.
    const codec = await detectVideoCodec(file);
    if (codec.isHevc) {
      return setError(
        "Video HEVC (H.265) formatındadır — Android və Chrome-da oynamır. iPhone-da «Ən uyğun» formatda yenidən çək və ya YouTube-a yüklə.",
      );
    }
    setUploading("video");
    setVideoPct(0);
    // Poster — ilk kadr (1-ci saniyə): müştəri videonu açmamış nə olduğunu görsün.
    const poster = await captureVideoPoster(file, 1).catch(() => null);
    const res = await uploadAdminVideo("/api/admin/help-articles/video-upload", file, setVideoPct);
    if (!res.ok) {
      setUploading(null);
      return setError(res.error);
    }
    let posterUrl = "";
    if (poster?.posterFile) {
      const p = await uploadAdminImage("/api/admin/help-articles/image-upload", poster.posterFile);
      if (p.ok) posterUrl = p.url;
    }
    setUploading(null);
    setForm((f) => ({ ...f, videoUrl: res.url, videoPosterUrl: posterUrl || f.videoPosterUrl }));
  }

  async function save() {
    const steps = parseSteps(form.stepsText);
    if (!form.title.trim()) return setError("Problemin adını yaz");
    if (steps.length === 0) return setError("Ən azı bir addım yaz");
    if (form.videoUrl && !/^https?:\/\//i.test(form.videoUrl) && !form.videoUrl.startsWith("/cdn/")) {
      return setError("Video linki http(s):// ilə başlamalıdır");
    }
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/help-articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UPSERT",
        id: editingId === "NEW" ? undefined : editingId,
        service: form.service,
        category: form.category,
        title: form.title,
        screenText: form.screenText,
        devices: form.devices,
        kinds: form.kinds,
        steps,
        shortcut: form.shortcut || null,
        needsSupport: form.needsSupport,
        screenshotUrl: form.screenshotUrl || null,
        videoUrl: form.videoUrl || null,
        videoPosterUrl: form.videoPosterUrl || null,
        isActive: form.isActive,
        sortOrder: form.sortOrder,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      return setError(d.error ?? "Yadda saxlanmadı");
    }
    setEditingId(null);
    void load();
  }

  async function toggleActive(a: Article) {
    await fetch("/api/admin/help-articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "TOGGLE_ACTIVE", id: a.id, isActive: !a.isActive }),
    });
    void load();
  }

  async function remove(a: Article) {
    if (!(await dialog.confirm({ title: `«${a.title}» silinsin?`, confirmLabel: "Sil", tone: "danger" }))) return;
    await fetch("/api/admin/help-articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "DELETE", id: a.id }),
    });
    void load();
  }

  async function seed() {
    setSeeding(true);
    const res = await fetch("/api/admin/help-articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SEED_DEFAULTS" }),
    });
    const d = (await res.json().catch(() => ({}))) as { created?: number };
    setSeeding(false);
    void dialog.alert({
      title: d.created ? `${d.created} qaralama əlavə olundu` : "Bütün qaralamalar artıq var",
      message: d.created
        ? "Qaralamalar PASSİVDİR. Hər birini yoxla, video + ekran görüntüsü əlavə et, sonra 👁 ilə aktiv et."
        : undefined,
    });
    void load();
  }

  const yt = youTubeId(form.videoUrl);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[{ key: "ALL", label: "Hamısı" }, ...HELP_SERVICES].map((s) => (
          <button
            key={s.key}
            onClick={() => setService(s.key)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
              service === s.key ? "bg-violet-600 text-white" : "bg-admin-card text-zinc-700 hover:bg-admin-chip2"
            }`}
          >
            {s.label}
            {s.key !== "ALL" && counts.get(s.key) ? <span className="ml-1 opacity-70">{counts.get(s.key)}</span> : null}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          onClick={seed}
          disabled={seeding}
          className="inline-flex items-center gap-2 rounded-lg border border-admin-line px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-admin-chip2 disabled:opacity-50"
        >
          {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Hazır qaralamaları əlavə et
        </button>
        <button
          onClick={openNew}
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500"
        >
          <Plus className="h-4 w-4" /> Yeni problem
        </button>
      </div>

      {loading ? (
        <div className="py-20 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-violet-500" />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-admin-line bg-admin-card py-16 text-center text-sm text-zinc-500">
          Hələ problem yoxdur. «Hazır qaralamaları əlavə et» ən çox rast gəlinən problemləri passiv yaradır.
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((a) => {
            const answered = a.solvedCount + a.unsolvedCount;
            const rate = answered > 0 ? Math.round((a.solvedCount / answered) * 100) : null;
            return (
              <article
                key={a.id}
                className={`rounded-xl border border-admin-line bg-admin-card p-4 ${a.isActive ? "" : "opacity-60"}`}
              >
                <div className="flex gap-4">
                  {a.screenshotUrl || a.videoPosterUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={a.screenshotUrl || a.videoPosterUrl || ""}
                      alt=""
                      className="h-20 w-28 shrink-0 rounded-lg border border-admin-line object-cover"
                    />
                  ) : (
                    <span className="grid h-20 w-28 shrink-0 place-items-center rounded-lg border border-dashed border-admin-line text-[11px] text-zinc-400">
                      şəkil yoxdur
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-700">
                        {serviceLabel(a.service as HelpService)}
                      </span>
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600">
                        {HELP_CATEGORIES.find((c) => c.key === a.category)?.label ?? a.category}
                      </span>
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600">
                        {a.devices.length
                          ? a.devices.map((d) => HELP_DEVICES.find((x) => x.key === d)?.label ?? d).join(", ")
                          : "Bütün cihazlar"}
                      </span>
                      {a.videoUrl ? (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">▶ Video</span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">Video yoxdur</span>
                      )}
                      {!a.isActive && <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-zinc-700">Passiv</span>}
                    </div>
                    <p className="mt-1 text-base font-bold text-zinc-900">{a.title}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {a.steps.length} addım · {a.views} baxış ·{" "}
                      <ThumbsUp className="inline h-3 w-3 text-emerald-600" /> {a.solvedCount} ·{" "}
                      <ThumbsDown className="inline h-3 w-3 text-rose-600" /> {a.unsolvedCount}
                      {rate != null && (
                        <span className={`ml-1 font-bold ${rate < 50 ? "text-rose-600" : "text-emerald-700"}`}>
                          ({rate}% həll)
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-zinc-400">/profile/komek?problem={a.slug}</p>
                  </div>
                  <div className="flex shrink-0 items-start">
                    <button
                      onClick={() => toggleActive(a)}
                      title={a.isActive ? "Passiv et" : "Aktiv et"}
                      className={`rounded p-1.5 ${a.isActive ? "text-emerald-600" : "text-zinc-500"} hover:bg-admin-chip2`}
                    >
                      {a.isActive ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </button>
                    <button onClick={() => openEdit(a)} title="Redaktə et" className="rounded p-1.5 text-zinc-500 hover:text-violet-600">
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button onClick={() => remove(a)} title="Sil" className="rounded p-1.5 text-zinc-500 hover:text-rose-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-admin-line bg-admin-card p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">{editingId === "NEW" ? "Yeni problem" : "Problemi redaktə et"}</h3>
              <button onClick={() => setEditingId(null)} className="text-zinc-500 hover:text-zinc-900">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm text-zinc-700">
                  Xidmət
                  <select value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} className={field}>
                    {HELP_SERVICES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm text-zinc-700">
                  Qrup
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={field}>
                    {HELP_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-sm text-zinc-700">
                Problem — müştərinin dili ilə <span className="text-rose-600">*</span>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={field}
                  placeholder="TV «Netflix Evi» deyir, kod istəyir"
                />
              </label>

              <label className="block text-sm text-zinc-700">
                Ekrandakı yazı (axtarış üçün, istənilən dildə)
                <input
                  value={form.screenText}
                  onChange={(e) => setForm({ ...form, screenText: e.target.value })}
                  className={field}
                  placeholder="Your TV isn't part of the Netflix Household · Netflix Hanesi"
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Müştəri ekranda gördüyünü axtarışa yazır — TR / EN / RU variantlarını «·» ilə ayır.
                </p>
              </label>

              <div className="text-sm text-zinc-700">
                Cihazlar <span className="text-[11px] text-zinc-500">(heç biri seçilməsə — bütün cihazlar)</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {HELP_DEVICES.map((d) => (
                    <label
                      key={d.key}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                        form.devices.includes(d.key) ? "border-violet-500 bg-violet-50 text-violet-700" : "border-admin-line"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={form.devices.includes(d.key)}
                        onChange={() => setForm({ ...form, devices: toggle(form.devices, d.key) })}
                      />
                      {d.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="text-sm text-zinc-700">
                Abunəlik növü <span className="text-[11px] text-zinc-500">(heç biri seçilməsə — hamısı)</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {HELP_KINDS.map((k) => (
                    <label
                      key={k.key}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs ${
                        form.kinds.includes(k.key) ? "border-violet-500 bg-violet-50 text-violet-700" : "border-admin-line"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={form.kinds.includes(k.key)}
                        onChange={() => setForm({ ...form, kinds: toggle(form.kinds, k.key) })}
                      />
                      {k.label}
                    </label>
                  ))}
                </div>
              </div>

              <label className="block text-sm text-zinc-700">
                Addımlar — hər sətir bir addım <span className="text-rose-600">*</span>
                <textarea
                  value={form.stepsText}
                  onChange={(e) => setForm({ ...form, stepsText: e.target.value })}
                  rows={6}
                  className={field}
                  placeholder={"TV-də «Müvəqqəti izlə» seç.\nKodu e-poçta göndər.\nAşağıdakı «Netflix kodu» blokundan kodu götür."}
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Qısa, bir hərəkətli cümlələr. Əvvəldəki «1.» / «-» özü silinir. Ən çox 12 addım.
                </p>
              </label>

              {/* Video */}
              <div className="rounded-xl border border-admin-line p-3 text-sm text-zinc-700">
                <p className="font-semibold">Video</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Telefonda ekran yazısı və ya TV-nin videosu — MP4 (H.264), 200 MB-a qədər. Ya da YouTube linki yapışdır.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    ref={vidRef}
                    type="file"
                    accept="video/mp4,video/webm"
                    className="hidden"
                    onChange={(e) => {
                      void pickVideo(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => vidRef.current?.click()}
                    disabled={uploading != null}
                    className="inline-flex items-center gap-2 rounded-lg border border-admin-line px-3 py-2 text-sm hover:bg-admin-chip2 disabled:opacity-50"
                  >
                    {uploading === "video" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}
                    {uploading === "video" ? `Yüklənir… ${videoPct}%` : form.videoUrl && !yt ? "Videonu dəyiş" : "Video yüklə"}
                  </button>
                  {form.videoUrl && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, videoUrl: "", videoPosterUrl: "" })}
                      className="text-xs text-rose-600 hover:underline"
                    >
                      Videonu sil
                    </button>
                  )}
                </div>
                <input
                  value={form.videoUrl}
                  onChange={(e) => setForm({ ...form, videoUrl: e.target.value })}
                  className={field}
                  placeholder="və ya https://youtu.be/…"
                />
                {form.videoUrl && !yt && (
                  <video
                    src={form.videoUrl}
                    poster={form.videoPosterUrl || undefined}
                    controls
                    preload="metadata"
                    className="mt-2 max-h-64 rounded-lg bg-black"
                  />
                )}
                {yt && <p className="mt-1 text-[11px] text-emerald-700">YouTube videosu tanındı ({yt}).</p>}
              </div>

              {/* Ekran görüntüsü */}
              <div className="text-sm text-zinc-700">
                Ekran görüntüsü — müştəri öz ekranı ilə müqayisə edir (tövsiyə olunur)
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <input
                    ref={imgRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void pickImage(e.target.files?.[0], "screenshotUrl");
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => imgRef.current?.click()}
                    disabled={uploading != null}
                    className="inline-flex items-center gap-2 rounded-lg border border-admin-line px-3 py-2 text-sm hover:bg-admin-chip2 disabled:opacity-50"
                  >
                    {uploading === "image" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                    {form.screenshotUrl ? "Şəkli dəyiş" : "Şəkil yüklə"}
                  </button>
                  {form.screenshotUrl && (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={form.screenshotUrl} alt="" className="h-16 rounded border border-admin-line object-cover" />
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, screenshotUrl: "" })}
                        className="text-xs text-rose-600 hover:underline"
                      >
                        Sil
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm text-zinc-700">
                  Qısayol düyməsi
                  <select value={form.shortcut} onChange={(e) => setForm({ ...form, shortcut: e.target.value })} className={field}>
                    <option value="">Yoxdur</option>
                    {HELP_ACTIONS.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm text-zinc-700">
                  Sıra
                  <input
                    type="number"
                    value={form.sortOrder}
                    onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
                    className={field}
                  />
                </label>
              </div>

              <label className="flex items-start gap-2 text-sm text-zinc-700">
                <input
                  type="checkbox"
                  checked={form.needsSupport}
                  onChange={(e) => setForm({ ...form, needsSupport: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  Müştəri özü tam həll edə bilmir — «Bizə yaz» düyməsi addımların altında dərhal görünsün
                </span>
              </label>
              <label className="flex items-center gap-2 text-sm text-zinc-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                />
                Aktiv (müştərilər görür)
              </label>

              {error && <p className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

              <div className="flex justify-end gap-2">
                <button onClick={() => setEditingId(null)} className="rounded-lg px-4 py-2 text-sm text-zinc-600 hover:bg-admin-chip2">
                  Ləğv et
                </button>
                <button
                  onClick={save}
                  disabled={saving || uploading != null}
                  className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />} Yadda saxla
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
