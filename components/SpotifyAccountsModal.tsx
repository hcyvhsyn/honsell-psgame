"use client";

import { useId, useRef, useState } from "react";
import { ArrowRight, Check, Eye, EyeOff, ExternalLink, Info, KeyRound, Plus, ShoppingBag, UserRound, X } from "lucide-react";
import { newPasswordChecks, newPasswordValid } from "@/lib/accountPassword";
import type { PlatformAccountCredential } from "@/lib/cart";
import SpotifyPurchaseDialog from "./SpotifyPurchaseDialog";
import styles from "./SpotifyPlanPicker.module.css";

/** Shared by Spotify's purchase page and storefront banners. Cart data is unchanged. */
export default function SpotifyAccountsModal({ title, slots, priceAznCents, hasTerms = false, onClose, onOpenTerms, onSubmit }: {
  title: string;
  slots: number;
  priceAznCents?: number;
  hasTerms?: boolean;
  onClose: () => void;
  onOpenTerms?: () => void;
  onSubmit: (accounts: PlatformAccountCredential[], hasAccount: boolean) => void;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [hasAccount, setHasAccount] = useState(true);
  const [rows, setRows] = useState<PlatformAccountCredential[]>(() => Array.from({ length: slots }, () => ({ email: "", password: "" })));
  const [visible, setVisible] = useState<boolean[]>(() => Array.from({ length: slots }, () => false));
  const [accepted, setAccepted] = useState(!hasTerms);
  const [error, setError] = useState<{ message: string; field: string } | null>(null);

  function patch(index: number, field: keyof PlatformAccountCredential, value: string) {
    setRows((previous) => previous.map((row, i) => i === index ? { ...row, [field]: value } : row));
    setError(null);
  }

  function fail(message: string, field: string) {
    setError({ message, field });
    const input = formRef.current?.elements.namedItem(field);
    if (input instanceof HTMLElement) input.focus();
  }

  function submit() {
    const cleaned: PlatformAccountCredential[] = [];
    for (let i = 0; i < rows.length; i++) {
      const email = rows[i].email.trim().toLowerCase();
      const password = rows[i].password;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(`${i + 1}-ci hesab üçün düzgün e-poçt daxil et.`, `email-${i}`);
      if (hasAccount && password.length < 4) return fail(`${i + 1}-ci hesab üçün şifrə daxil et (ən azı 4 simvol).`, `password-${i}`);
      if (!hasAccount && !newPasswordValid(password)) return fail(`${i + 1}-ci hesab üçün ən azı 10 simvol, hərf və xüsusi simvoldan ibarət şifrə seç.`, `password-${i}`);
      cleaned.push({ email, password });
    }
    if (hasTerms && !accepted) return fail("Davam etmək üçün istifadə şərtlərini qəbul et.", "accept-terms");
    onSubmit(cleaned, hasAccount);
  }

  return (
    <SpotifyPurchaseDialog title="Spotify hesab məlumatları" onClose={onClose}>
      <header className={styles.dialogHeader}><div><span className={styles.eyebrow}>03 / HESAB MƏLUMATLARI</span><h2>Premium-u hara qoşaq?</h2><p>{title}</p></div><button type="button" className={styles.close} onClick={onClose} aria-label="Bağla"><X size={20} /></button></header>
      <form ref={formRef} noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <div className={styles.formContent}>
          <fieldset className={styles.accountChoice}><legend>Spotify hesab{slots > 1 ? "ların" : "ın"} var?</legend><div>
            <label className={hasAccount ? styles.selected : ""}><input className={styles.radio} type="radio" name={`${id}-account-status`} checked={hasAccount} onChange={() => { setHasAccount(true); setError(null); }} /><UserRound size={18} aria-hidden="true" /><span>Mövcud hesab{slots > 1 ? "lar" : "ım"}<small>Premium bu hesaba qoşulsun</small></span>{hasAccount && <Check size={14} aria-hidden="true" />}</label>
            <label className={!hasAccount ? styles.selected : ""}><input className={styles.radio} type="radio" name={`${id}-account-status`} checked={!hasAccount} onChange={() => { setHasAccount(false); setError(null); }} /><Plus size={18} aria-hidden="true" /><span>Yeni hesab{slots > 1 ? "lar" : ""}<small>Yeni hesab yaradılsın</small></span>{!hasAccount && <Check size={14} aria-hidden="true" />}</label>
          </div></fieldset>

          <div className={styles.infoBox}><Info size={16} aria-hidden="true" />{hasAccount ? <p>Hesabının giriş məlumatlarını yaz. <a href="https://www.spotify.com/password-reset/" target="_blank" rel="noopener noreferrer">Şifrəni unutmusansa, yenilə <ExternalLink size={12} aria-hidden="true" /></a></p> : <p>Spotify-da qeydiyyatdan keçməmiş e-poçt və yeni hesab üçün istədiyin şifrəni daxil et.</p>}</div>

          {rows.map((row, i) => {
            const checks = newPasswordChecks(row.password);
            return (
              <fieldset key={i} className={styles.accountFields}>
                <legend><span>{String(i + 1).padStart(2, "0")}</span> {hasAccount ? "Hesab" : "Yeni hesab"} {i + 1}{slots > 1 && <small>{slots} hesabdan {i + 1}-ci</small>}</legend>
                <div className={styles.field}><label htmlFor={`${id}-email-${i}`}>E-poçt</label><input id={`${id}-email-${i}`} name={`email-${i}`} type="email" inputMode="email" autoComplete={`section-spotify-${i} username`} autoCapitalize="none" spellCheck={false} value={row.email} onChange={(event) => patch(i, "email", event.target.value)} placeholder="hesab@example.com" aria-invalid={error?.field === `email-${i}`} aria-describedby={error?.field === `email-${i}` ? `${id}-error` : undefined} /></div>
                <div className={styles.field}><label htmlFor={`${id}-password-${i}`}>{hasAccount ? "Şifrə" : "Yeni şifrə"}</label><div className={styles.passwordField}><input id={`${id}-password-${i}`} name={`password-${i}`} type={visible[i] ? "text" : "password"} autoComplete={`section-spotify-${i} ${hasAccount ? "current-password" : "new-password"}`} value={row.password} onChange={(event) => patch(i, "password", event.target.value)} placeholder={hasAccount ? "Hesab şifrəsi" : "Ən azı 10 simvol"} aria-invalid={error?.field === `password-${i}`} aria-describedby={error?.field === `password-${i}` ? `${id}-error` : undefined} /><button type="button" onClick={() => setVisible((previous) => previous.map((value, index) => index === i ? !value : value))} aria-label={`${i + 1}-ci hesabın şifrəsini ${visible[i] ? "gizlət" : "göstər"}`} aria-pressed={visible[i]}>{visible[i] ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                  {!hasAccount && <ul className={styles.passwordRules}>{[{ ok: checks.len, text: "10+ simvol" }, { ok: checks.letter, text: "Bir hərf" }, { ok: checks.special, text: "Xüsusi simvol" }].map((rule) => <li key={rule.text} data-valid={rule.ok}><Check size={11} aria-hidden="true" />{rule.text}</li>)}</ul>}
                </div>
              </fieldset>
            );
          })}

          {(hasTerms || onOpenTerms) && <div className={styles.consent}>{hasTerms && <label><input type="checkbox" name="accept-terms" checked={accepted} onChange={(event) => { setAccepted(event.target.checked); setError(null); }} aria-invalid={error?.field === "accept-terms"} aria-describedby={error?.field === "accept-terms" ? `${id}-error` : undefined} /><span>Şərtləri oxudum və qəbul edirəm.</span></label>}{onOpenTerms && <button type="button" onClick={onOpenTerms}>Şərtləri oxu <ArrowRight size={13} aria-hidden="true" /></button>}</div>}
          {error && <p id={`${id}-error`} className={styles.formError} role="alert"><Info size={16} aria-hidden="true" />{error.message}</p>}
        </div>
        <footer className={styles.formFooter}><div>{priceAznCents != null ? <><span>Yekun ödəniş</span><strong>{(priceAznCents / 100).toFixed(2)} ₼</strong></> : <><KeyRound size={16} aria-hidden="true" /><span>{slots} Premium hesab</span></>}</div><button type="submit" className={styles.primary}><ShoppingBag size={17} aria-hidden="true" /> Səbətə əlavə et</button></footer>
      </form>
    </SpotifyPurchaseDialog>
  );
}
