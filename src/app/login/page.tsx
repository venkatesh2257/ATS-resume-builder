import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { Sparkles, ShieldCheck, Rocket } from "lucide-react";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) {
    redirect("/");
  }

  const hasGoogle = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const hasGithub = Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET);
  const hasLinkedIn = Boolean(process.env.AUTH_LINKEDIN_ID && process.env.AUTH_LINKEDIN_SECRET);

  return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-950 px-4 py-12">
      <div className="w-full max-w-md space-y-8 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-8 shadow-2xl backdrop-blur">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <Rocket className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AutoApply Open</h1>
          <p className="text-sm text-zinc-400">
            Upload your resume once. Search 100% real job boards and apply autonomously.
          </p>
        </div>

        <div className="space-y-3">
          {hasGoogle && (
            <form
              action={async () => {
                "use server";
                await signIn("google", { redirectTo: "/" });
              }}
            >
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-3 rounded-xl border border-zinc-700 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-100 cursor-pointer"
              >
                Continue with Google
              </button>
            </form>
          )}

          {hasGithub && (
            <form
              action={async () => {
                "use server";
                await signIn("github", { redirectTo: "/" });
              }}
            >
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-3 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-3 text-sm font-semibold text-white transition hover:bg-zinc-700 cursor-pointer"
              >
                Continue with GitHub
              </button>
            </form>
          )}

          {hasLinkedIn && (
            <form
              action={async () => {
                "use server";
                await signIn("linkedin", { redirectTo: "/" });
              }}
            >
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#0A66C2] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#0958a8] cursor-pointer"
              >
                Continue with LinkedIn
              </button>
            </form>
          )}

          {(!hasGoogle || !hasGithub || !hasLinkedIn) && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400">
              <p className="font-medium text-zinc-300 mb-1">OAuth Providers Ready</p>
              <p>
                Add <code className="text-emerald-400">AUTH_GOOGLE_ID</code>,{" "}
                <code className="text-emerald-400">AUTH_GITHUB_ID</code>, or{" "}
                <code className="text-emerald-400">AUTH_LINKEDIN_ID</code> in <code className="text-zinc-300">.env</code> to enable
                1-click social login buttons.
              </p>
            </div>
          )}

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-zinc-800" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-zinc-900 px-2 text-zinc-500">Or continue with email</span>
            </div>
          </div>

          <form
            action={async (formData) => {
              "use server";
              await signIn("guest-email", {
                email: formData.get("email"),
                name: formData.get("name"),
                redirectTo: "/",
              });
            }}
            className="space-y-3"
          >
            <input
              name="name"
              type="text"
              placeholder="Full Name (e.g. Venkatesh M)"
              required
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            <input
              name="email"
              type="email"
              placeholder="you@example.com"
              required
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 cursor-pointer"
            >
              Continue to Workspace
            </button>
          </form>
        </div>

        <div className="flex items-center justify-between pt-2 text-xs text-zinc-500">
          <span className="flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> 100% Open Source
          </span>
          <span className="flex items-center gap-1">
            <Sparkles className="h-3.5 w-3.5 text-emerald-500" /> Free Forever Stack
          </span>
        </div>
      </div>
    </div>
  );
}
