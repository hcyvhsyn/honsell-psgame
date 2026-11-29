"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import AuthPageShell from "@/components/auth/AuthPageShell";
import LoginForm from "@/components/auth/LoginForm";
import { safeNextPath } from "@/lib/phoneAuthShared";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}

/** Giriş səhifəsi — modal ilə EYNİ forma (`LoginForm variant="page"`): WhatsApp nömrəsi + şifrə və ya WhatsApp kodu (2026-11). */
function LoginInner() {
  const search = useSearchParams();
  const next = safeNextPath(search.get("next"), "/");

  return (
    <AuthPageShell
      mode="login"
      title="Daxil ol"
      subtitle="WhatsApp nömrənlə daxil ol — şifrə və ya WhatsApp kodu ilə"
      next={next !== "/" ? next : undefined}
    >
      <LoginForm variant="page" next={next} />
    </AuthPageShell>
  );
}
