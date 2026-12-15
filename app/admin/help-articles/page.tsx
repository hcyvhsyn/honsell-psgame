import HelpArticlesAdminClient from "./HelpArticlesAdminClient";

export const dynamic = "force-dynamic";

export default function AdminHelpArticlesPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight">Problem həlli (videolar)</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Müştəri profilində &laquo;Kömək&raquo; bölməsi (/profile/komek): abunəlik → cihaz → &laquo;ekranda nə
          görürsən?&raquo; → video + addımlar. Hər problemə ekran görüntüsü və qısa video əlavə et — müştəri öz
          ekranını tanısın. Həll faizi aşağı olan videonu dəyiş. Linki (/profile/komek?problem=…) WhatsApp-da
          müştəriyə də göndərə bilərsən.
        </p>
      </div>
      <HelpArticlesAdminClient />
    </div>
  );
}
