import { requireStaff } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { LibraryAdmin } from "@/components/edstellar/LibraryAdmin";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const t = await getT();
  return { title: t("Library · Edstellar portal") };
}

// Edstellar portal: the competency & skills library (curation, publishing, client submissions).
export default async function EdstellarLibrary() {
  const staff = await requireStaff();
  return <LibraryAdmin staff={staff} />;
}
