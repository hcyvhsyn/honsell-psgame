import { revalidateTag, unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  isHelpAction,
  isHelpCategory,
  isHelpDevice,
  isHelpService,
  type HelpArticleView,
} from "./shared";

/** Problem həlli bələdçisi — server hissəsi (oxuma keşi). Admin dəyişəndə `revalidateHelpArticles()`. */

export const HELP_ARTICLES_TAG = "help-articles";

type Row = {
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
};

export function toHelpView(r: Row): HelpArticleView | null {
  if (!isHelpService(r.service)) return null;
  return {
    slug: r.slug,
    service: r.service,
    devices: r.devices.filter(isHelpDevice),
    kinds: r.kinds,
    category: isHelpCategory(r.category) ? r.category : "OTHER",
    title: r.title,
    screenText: r.screenText,
    screenshotUrl: r.screenshotUrl,
    videoUrl: r.videoUrl,
    videoPosterUrl: r.videoPosterUrl,
    steps: r.steps,
    action: isHelpAction(r.action) ? r.action : null,
    needsSupport: r.needsSupport,
  };
}

/** Aktiv məqalələr (müştəri görünüşü). Cədvəl kiçikdir — hamısı bir dəfəyə, 10 dəq. keş + admin tag-ı. */
export const listHelpArticles = unstable_cache(
  async (): Promise<HelpArticleView[]> => {
    const rows = await prisma.helpArticle.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        slug: true,
        service: true,
        devices: true,
        kinds: true,
        category: true,
        title: true,
        screenText: true,
        screenshotUrl: true,
        videoUrl: true,
        videoPosterUrl: true,
        steps: true,
        action: true,
        needsSupport: true,
      },
    });
    return rows.map(toHelpView).filter((x): x is HelpArticleView => x != null);
  },
  ["help-articles-v1"],
  { revalidate: 600, tags: [HELP_ARTICLES_TAG] },
);

export function revalidateHelpArticles(): void {
  revalidateTag(HELP_ARTICLES_TAG);
}
