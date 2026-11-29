"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Gamepad2,
  Grid2X2,
  Headphones,
  Play,
  Plus,
  Sparkles,
} from "lucide-react";
import styles from "./HomeWorldPicker.module.css";

const SESSION_KEY = "honsell:world-picker:v1";
type World = "games" | "entertainment" | "all";

/** A presentation-only welcome screen. Choices lead to existing store sections. */
export default function HomeWorldPicker() {
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // A direct section link should take the visitor to that section immediately.
    if (window.location.hash) return;
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return;
    } catch {
      // The picker also works when browser storage is unavailable.
    }
    setIsOpen(true);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector<HTMLElement>("#world-picker-title")?.focus({ preventScroll: true });

    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  function choose(world: World) {
    try {
      sessionStorage.setItem(SESSION_KEY, world);
    } catch {
      // Storage is optional; it must never block a store visit.
    }
    // Close synchronously so a following anchor click can scroll the page.
    dialogRef.current?.close();
    setIsOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <div className={`site-container ${styles.reopenBar}`}>
        <button
          ref={triggerRef}
          type="button"
          className={styles.reopen}
          aria-haspopup="dialog"
          aria-controls="home-world-picker"
          onClick={() => setIsOpen(true)}
        >
          <span className={styles.worldDots} aria-hidden="true"><i /><i /></span>
          Öz dünyanı seç
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </div>

      <dialog
        ref={dialogRef}
        id="home-world-picker"
        className={styles.dialog}
        aria-labelledby="world-picker-title"
        aria-describedby="world-picker-description"
        onCancel={(event) => {
          event.preventDefault();
          choose("all");
        }}
      >
        {isOpen && (
          <div className={styles.screen}>
            <header className={styles.header}>
              <Image src="/honsell-logo.svg" alt="Honsell" width={145} height={25} className={styles.logo} />
              <button type="button" className={styles.skip} onClick={() => choose("all")}>
                Birbaşa mağazaya <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            </header>

            <div className={styles.content}>
              <div className={styles.intro}>
                <span className={styles.eyebrow}><Sparkles size={13} aria-hidden="true" /> XOŞ GƏLMİSƏN, ÖZ DÜNYANA</span>
                <h2 id="world-picker-title" tabIndex={-1}>Sənin dünyan. <span>Sənin seçimin.</span></h2>
                <p id="world-picker-description">Hansı məhsullarımızı görmək istəyirsən?</p>
              </div>

              <div className={styles.worlds}>
                <Link
                  href="/oyunlar"
                  prefetch={false}
                  className={`${styles.world} ${styles.gaming}`}
                  onClick={() => choose("games")}
                  aria-label="Oyun dünyası — oyunlara bax"
                >
                  <span className={styles.cardTop}>
                    <span className={styles.category}><Gamepad2 size={15} aria-hidden="true" /> OYUN DÜNYASI</span>
                    <span className={styles.worldNumber} aria-hidden="true">01 / PLAY</span>
                  </span>

                  <span className={styles.gameArt} aria-hidden="true">
                    <span className={styles.orbit} />
                    <span className={styles.gameWord}>PLAY</span>
                    <Image
                      src="/ps-controller.png"
                      alt=""
                      width={1434}
                      height={1080}
                      sizes="(max-width: 640px) 100vw, 600px"
                      className={styles.controller}
                    />
                    <span className={styles.gameTag}><Plus size={13} /> Yeni macəraya başla</span>
                    <span className={styles.psSymbols}>△ <span>○</span> × □</span>
                  </span>

                  <span className={styles.cardBottom}>
                    <span className={styles.tags}><span>PlayStation</span><span>PS Plus</span><span>Gift Card</span></span>
                    <span className={styles.cardTitle}>Növbəti səviyyə<br /><span>səni gözləyir.</span></span>
                    <span className={styles.cardDescription}>Yeni oyunlar, böyük macəralar və sənin qaydaların.</span>
                    <span className={styles.cardCta}>Oyunlara bax <span><ArrowUpRight size={22} aria-hidden="true" /></span></span>
                  </span>
                </Link>

                <span className={styles.orBadge} aria-hidden="true">və ya</span>

                <a
                  href="#izle-dinle"
                  className={`${styles.world} ${styles.entertainment}`}
                  onClick={() => choose("entertainment")}
                  aria-label="Streaming və musiqi — abunəliklərə bax"
                >
                  <span className={styles.cardTop}>
                    <span className={styles.category}><Headphones size={15} aria-hidden="true" /> STREAMING & MUSİQİ</span>
                    <span className={styles.worldNumber} aria-hidden="true">02 / CHILL</span>
                  </span>

                  <span className={styles.entertainmentArt} aria-hidden="true">
                    <span className={styles.chillWord}>CHILL</span>
                    <span className={styles.record}><span className={styles.recordLabel}><AudioLines size={35} /></span></span>
                    <span className={styles.cinemaCard}>
                      <span className={styles.cinemaTop}><Image src="/brands/netflix-n.webp" alt="" width={24} height={32} /><span>İZLƏMƏYƏ DƏYƏR</span></span>
                      <span className={styles.cinemaMoon} />
                      <span className={styles.cinemaHill} />
                      <span className={styles.cinemaTitle}>Bir az fasilə.<br />Bir başqa dünya.</span>
                      <span className={styles.cinemaPlay}><Play size={12} fill="currentColor" /> Film gecəsi</span>
                    </span>
                    <span className={styles.musicPlayer}>
                      <span className={styles.albumArt}><Headphones size={25} /></span>
                      <span className={styles.track}><strong>Sənin ritmin.</strong><span>Günün səsli tərəfi</span></span>
                      <Image src="/brands/spotify.webp" alt="" width={25} height={25} className={styles.spotify} />
                      <span className={styles.equalizer}>{[0, 1, 2, 3, 4].map((bar) => <i key={bar} />)}</span>
                      <span className={styles.progress}><i /></span>
                    </span>
                    <span className={styles.soundTag}><AudioLines size={14} /> Həyatın səsini aç</span>
                  </span>

                  <span className={styles.cardBottom}>
                    <span className={styles.tags}><span>Netflix</span><span>Spotify</span><span>və daha çox</span></span>
                    <span className={styles.cardTitle}>İstədiyini izlə.<br /><span>Sevdiyini dinlə.</span></span>
                    <span className={styles.cardDescription}>Bir bölüm də, bir mahnı da. Zövqünə uyğun abunəliklər.</span>
                    <span className={styles.cardCta}>Abunəliklərə bax <span><ArrowUpRight size={22} aria-hidden="true" /></span></span>
                  </span>
                </a>
              </div>

              <div className={styles.allWorlds}>
                <span className={styles.allHint}>Özünü bir dünya ilə məhdudlaşdırma.</span>
                <button type="button" onClick={() => choose("all")} className={styles.allButton}>
                  <Grid2X2 size={17} aria-hidden="true" /> Hamısına bax <ArrowRight size={17} aria-hidden="true" />
                </button>
              </div>
            </div>

            <footer className={styles.footer}>
              <span>OYNA. İZLƏ. DİNLƏ.</span>
              <span>Bir seçimlə başla. <ArrowDown size={12} aria-hidden="true" /> İstədiyin an dəyiş.</span>
              <span>HƏR ŞEY SƏNİN ÜÇÜN.</span>
            </footer>
          </div>
        )}
      </dialog>
    </>
  );
}
