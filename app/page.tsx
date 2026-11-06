import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { homeForRole } from "@/lib/constants";

// Root: send authenticated users to their portal home, everyone else to login.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  redirect("/" + homeForRole(user.role));
}
