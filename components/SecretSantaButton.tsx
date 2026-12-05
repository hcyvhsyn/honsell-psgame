import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";
import type { CSSProperties } from "react";
import styles from "./SecretSantaButton.module.css";

const LIGHT_COLORS = ["#ffda86", "#ff8f87", "#a8ecc2", "#ffda86", "#ffb3a7", "#ffda86", "#a8ecc2", "#ff8f87", "#ffda86", "#a8ecc2"];

function Santa() {
  return (
    <svg viewBox="0 0 100 104" fill="none" aria-hidden="true" focusable="false">
      <path d="M17 100c1-22 13-31 33-31s32 9 33 31" fill="#B52E42" />
      <path d="M43 80h14v22H43z" fill="#FFF4DD" />
      <path d="M15 97h70v7H15z" fill="#663341" />
      <path d="M44 95h12v9H44z" fill="#F2CA75" />
      <ellipse cx="50" cy="56" rx="30" ry="31" fill="#FFF4DD" />
      <ellipse cx="50" cy="51" rx="23" ry="24" fill="#F3BC99" />
      <path d="M25 57c-2 17 10 34 25 37 15-3 27-20 25-37-10 2-12 7-25 7s-15-5-25-7" fill="#FFF9EB" />
      <path d="M29 61c8-9 14-9 21-5 7-4 13-4 21 5-9 6-15 6-21 0-6 6-12 6-21 0" fill="#FFF9EB" />
      <path d="M43 71q7 6 14 0" stroke="#C27D69" strokeWidth="2.5" strokeLinecap="round" />
      <ellipse cx="50" cy="56" rx="6" ry="4" fill="#E39A82" />
      <circle cx="39" cy="47" r="2.5" fill="#463A36" />
      <path d="m58 47 5-1" stroke="#463A36" strokeWidth="2.5" strokeLinecap="round" />
      <ellipse cx="32" cy="54" rx="4" ry="2.5" fill="#E79483" />
      <ellipse cx="68" cy="54" rx="4" ry="2.5" fill="#E79483" />
      <path d="M23 33C29 8 43 2 59 8c11 4 12 15 24 17l-8 9c-9-2-12-8-15-13l6 15" fill="#DB4053" />
      <path d="M28 28C34 13 43 8 52 10" stroke="#EF6E76" strokeWidth="3" strokeLinecap="round" />
      <rect x="19" y="30" width="55" height="13" rx="6.5" fill="#FFFAEE" />
      <circle cx="83" cy="29" r="9" fill="#FFFAEE" />
    </svg>
  );
}

function ChristmasTree() {
  return (
    <svg viewBox="0 0 110 118" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="secret-santa-tree-shade" x1="32" y1="24" x2="77" y2="104" gradientUnits="userSpaceOnUse">
          <stop stopColor="#69AD81" /><stop offset="1" stopColor="#21634D" />
        </linearGradient>
      </defs>
      <path d="M48 95h13v19H48z" fill="#BF9860" />
      <path d="m55 19 22 31H65l24 29H74l25 27H11l25-27H21l24-29H33z" fill="url(#secret-santa-tree-shade)" />
      <path d="m55 19-9 31h-9l-8 24h17l-16 32H11l25-27H21l24-29H33z" fill="#80B98C" opacity=".24" />
      <path d="M39 47c9 5 22 8 35 8M31 72c12 7 30 12 49 12M24 95c15 4 35 7 63 3" stroke="#EAC87F" strokeWidth="2" strokeLinecap="round" />
      <g fill="#F6D88B"><circle cx="47" cy="50" r="3" /><circle cx="63" cy="79" r="3" /><circle cx="38" cy="97" r="3" /><circle cx="85" cy="98" r="3" /></g>
      <g fill="#E97870"><circle cx="62" cy="61" r="4" /><circle cx="42" cy="82" r="4" /><circle cx="69" cy="99" r="4" /></g>
      <g fill="#FFF2BF"><circle cx="53" cy="34" r="2" /><circle cx="33" cy="69" r="2" /><circle cx="78" cy="75" r="2" /><circle cx="54" cy="89" r="2" /></g>
      <path d="m55 3 4 9 10 1-8 7 2 10-8-5-9 5 3-10-8-7 10-1z" fill="#FFE2A0" />
      <path d="m55 3 1 14 7 13-8-5-9 5 10-13-15-4 10-1z" fill="#E8BD68" />
      <rect x="11" y="99" width="24" height="17" rx="3" fill="#D35761" />
      <path d="M21 99h5v17h-5z" fill="#FFE5B0" />
      <rect x="72" y="103" width="26" height="13" rx="3" fill="#E9C884" />
      <path d="M83 103h4v13h-4z" fill="#BB5A58" />
    </svg>
  );
}

/** A seasonal link; finite, compositor-only motion is gated by ScrollAnimationManager. */
export default function SecretSantaButton() {
  return (
    <div className={`site-container ${styles.container}`}>
      <Link
        href="/advent"
        prefetch={false}
        className={styles.button}
        data-scroll-anim
        aria-label="Secret Santa hədiyyəsi — hədiyyə təqvimini hazırla"
      >
        <span className={styles.sheen} aria-hidden="true" />
        <span className={styles.lights} aria-hidden="true">
          {LIGHT_COLORS.map((color, index) => (
            <i key={index} className={styles.bulb} style={{ "--bulb-color": color, "--bulb-delay": `${index * 110}ms` } as CSSProperties} />
          ))}
        </span>
        <span className={styles.santa}><Santa /></span>
        <span className={styles.copy}>
          <span className={styles.eyebrow}><Sparkles size={11} aria-hidden="true" /> YENİ İL SEVİNCİNİ PAYLAŞ</span>
          <span className={styles.title}>Secret Santa <span>hədiyyəsi</span></span>
          <span className={styles.subtitle}>Bir təqvim dolusu sürpriz, sevdiyin insan üçün.</span>
        </span>
        <span className={styles.tree}><ChristmasTree /></span>
        <span className={styles.action}><span>Hədiyyəni hazırla</span><ArrowUpRight size={20} aria-hidden="true" /></span>
        <span className={styles.snow} aria-hidden="true"><i>✦</i><i>✧</i><i>✦</i></span>
      </Link>
    </div>
  );
}
