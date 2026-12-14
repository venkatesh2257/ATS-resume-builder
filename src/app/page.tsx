import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import DashboardClient from "@/components/DashboardClient";

export default async function HomePage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  return (
    <DashboardClient
      user={session.user}
      signOutAction={async () => {
        "use server";
        await signOut({ redirectTo: "/login" });
      }}
    />
  );
}
