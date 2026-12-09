import { CalendarCheck, UserRound, Wrench } from "lucide-react";
import { GYM, GymEmblem, GymLogo, Mark, Wordmark } from "@/components/brand/logo";
import { Spotlight } from "@/components/ui/spotlight-new";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

const GOLD = (a: number, b: number, c: number) =>
  `radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(41, 75%, 72%, ${a}) 0, hsla(41, 64%, 58%, ${b}) 50%, hsla(38, 64%, 47%, ${c}) 80%)`;

const POINTS = [
  { icon: CalendarCheck, text: "Members, plans and renewals in one place" },
  { icon: UserRound, text: "Trainers and their clients, at a glance" },
  { icon: Wrench, text: "Equipment service reminders before anything breaks" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string }> }) {
  const { next, expired } = await searchParams;
  return (
    <main className="grid min-h-dvh bg-background lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden border-r bg-sidebar p-10 lg:flex lg:flex-col lg:justify-between">
        <Spotlight gradientFirst={GOLD(0.1, 0.03, 0)} gradientSecond={GOLD(0.07, 0.02, 0)} gradientThird={GOLD(0.05, 0.02, 0)} />
        <GymLogo width={440} className="relative ring-1 ring-border" />
        <div className="relative flex max-w-md flex-col gap-6">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">
            Run the whole gym <span className="text-brand-text">from one screen.</span>
          </h2>
          <ul className="flex flex-col gap-3 text-sm text-muted-foreground">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="grid size-8 place-items-center rounded-lg border bg-card text-foreground">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-muted-foreground">
          {GYM.name} · {GYM.branch}
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1.5">
            runs on <Mark size={12} /> <Wordmark height={7} />
          </span>
        </p>
      </section>

      <section className="grid place-items-center px-4 py-10">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex items-center gap-3 lg:hidden">
            <GymEmblem size={40} />
            <span className="grid gap-1">
              <span className="font-semibold tracking-tight text-brand-text">{GYM.name}</span>
              <span className="text-xs text-muted-foreground">{GYM.branch}</span>
            </span>
          </div>
          <Card className="animate-rise">
            <CardHeader>
              <CardTitle className="text-xl">Sign in</CardTitle>
              <CardDescription>{expired ? "Your session ended. Sign in again to carry on." : "Use your staff account."}</CardDescription>
            </CardHeader>
            <CardContent>
              <LoginForm next={next} />
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
