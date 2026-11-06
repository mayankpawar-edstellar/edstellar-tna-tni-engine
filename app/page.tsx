import { redirect } from "next/navigation";
import { getCurrentUser, getCurrentStaff } from "@/lib/auth/session";
import { homeForRole } from "@/lib/constants";

// Root: send authenticated users to their portal home (or the profile form), Edstellar staff to
// the Edstellar portal, everyone else to login.
export default async function Home() {
  const user = await getCurrentUser();
  if (user) redirect(user.profileComplete ? "/" + homeForRole(user.role) : "/profile");
  if (await getCurrentStaff()) redirect("/edstellar");
  redirect("/login");
}
