import { redirect } from "next/navigation";
import { getCurrentUser, portalFor } from "@/lib/auth/session";
import { homeForPortal } from "@/lib/constants";

// Root: send authenticated users to their portal home, everyone else to login.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  redirect("/" + homeForPortal(portalFor(user)));
}
