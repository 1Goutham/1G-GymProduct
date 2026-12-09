import { headers } from "next/headers";
import { ScanFace, Fingerprint, Server, Webhook, FlaskConical, Cpu } from "lucide-react";
import { getDevices, getLive } from "@/lib/data";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { CopyBlock, EventLogTable, TestPunch } from "@/components/modules/device-tools";
import { FingerprintArt } from "@/components/illustrations";
import { ago, clockSec } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Biometrics" };

export default async function DevicesPage() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-aathlytx-domain.com";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const base = `${proto}://${host}`;
  const [snap, devices] = await Promise.all([getLive(), getDevices()]);
  const s = { devices };

  const curl = `BODY='{"userId":"1042","deviceSerial":"CKUH224960231","direction":"in","method":"face"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$BIOMETRIC_WEBHOOK_SECRET" -hex | sed 's/^.* //')
curl -X POST ${base}/api/biometric/events \\
  -H "content-type: application/json" \\
  -H "x-aathlytx-signature: $SIG" \\
  -d "$BODY"`;

  return (
    <>
      <PageHeader eyebrow="System" title="Biometrics" subtitle="Face, fingerprint and palm terminals feed the live floor. Connect over the ZKTeco/eSSL ADMS push protocol or any middleware via a signed webhook." art={<FingerprintArt size={112} />} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {s.devices.map((d) => {
          const online = d.status === "online";
          return (
            <section key={d.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 animate-rise p-5">
              <div className="flex items-start justify-between">
                <span className="grid size-10 place-items-center rounded-2xl bg-muted text-foreground">{d.kind === "staff" ? <Fingerprint className="size-5" /> : <ScanFace className="size-5" />}</span>
                <Badge tone={online ? "ok" : "bad"} dot>
                  {online ? "Online" : "Offline"}
                </Badge>
              </div>
              <div className="mt-4 text-base font-semibold text-foreground">{d.name}</div>
              <div className="text-xs text-muted-foreground">{d.model}</div>
              <dl className="mt-4 grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-muted-foreground">Location</dt>
                <dd className="truncate text-right text-foreground/80">{d.location}</dd>
                <dt className="text-muted-foreground">Serial</dt>
                <dd className="num truncate text-right text-foreground/80">{d.serial}</dd>
                <dt className="text-muted-foreground">Templates</dt>
                <dd className="num text-right text-foreground/80">{d.templates.toLocaleString("en-IN")}</dd>
                <dt className="text-muted-foreground">Heartbeat</dt>
                <dd className={cn("text-right", online ? "text-foreground/80" : "text-bad")}>{ago(d.lastHeartbeat)}</dd>
                <dt className="text-muted-foreground">Source</dt>
                <dd className="text-right text-foreground/80">{d.source === "adms" ? "ADMS push" : d.source === "webhook" ? "Webhook" : d.source === "simulator" ? "Simulator" : "Test punch"}</dd>
              </dl>
            </section>
          );
        })}
      </div>

      <div id="connect" className="mb-5 grid scroll-mt-20 gap-5 lg:grid-cols-2">
        <Card
          title={
            <span className="inline-flex items-center gap-2">
              <Server className="size-4 text-s1" /> Option A · ADMS push (ZKTeco, eSSL)
            </span>
          }
          subtitle="No middleware. The terminal talks to Aathlytx directly."
        >
          <ol className="grid gap-2.5 text-sm leading-relaxed text-foreground/80">
            <li>
              <span className="font-medium text-foreground">1.</span> On the terminal: <span className="text-foreground">Menu → Comm. → Cloud Server Setting</span> (or <span className="text-foreground">ADMS</span>).
            </li>
            <li>
              <span className="font-medium text-foreground">2.</span> Server address <code className="rounded bg-muted px-1.5 font-mono text-xs">{host}</code>, port <code className="rounded bg-muted px-1.5 font-mono text-xs">{proto === "https" ? 443 : 80}</code>, HTTPS {proto === "https" ? "on" : "off"}.
            </li>
            <li>
              <span className="font-medium text-foreground">3.</span> Enrol members with their Aathlytx member number as the user ID (PIN).
            </li>
            <li>
              <span className="font-medium text-foreground">4.</span> The device appears here within a minute. Punches stream to the live floor in real time.
            </li>
          </ol>
          <div className="mt-4">
            <CopyBlock label="Endpoints the terminal will call" code={`GET  ${base}/iclock/cdata?SN=<serial>      # handshake\nPOST ${base}/iclock/cdata?SN=<serial>&table=ATTLOG\nGET  ${base}/iclock/getrequest?SN=<serial>  # heartbeat`} />
          </div>
        </Card>

        <Card
          title={
            <span className="inline-flex items-center gap-2">
              <Webhook className="size-4 text-s1" /> Option B · Signed webhook
            </span>
          }
          subtitle="For BioTime, eTimeTrackLite, Hikvision bridges or your own scripts."
        >
          <p className="text-sm leading-relaxed text-foreground/80">
            POST JSON to the events endpoint, signed with HMAC-SHA256 using <code className="rounded bg-muted px-1.5 font-mono text-xs">BIOMETRIC_WEBHOOK_SECRET</code>. Send one event or <code className="rounded bg-muted px-1.5 font-mono text-xs">{`{ "events": [...] }`}</code> up to 500 at a time.
          </p>
          <div className="mt-4">
            <CopyBlock code={curl} />
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="grid content-start gap-5">
          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <FlaskConical className="size-4 text-s1" /> Test a punch
              </span>
            }
            subtitle="Runs through the exact pipeline real terminals use."
          >
            <TestPunch />
          </Card>
          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <Cpu className="size-4 text-s1" /> Works with
              </span>
            }
          >
            <div className="flex flex-wrap gap-2">
              {["ZKTeco SpeedFace", "ZKTeco ProFace X", "ZKTeco MB/K series", "eSSL X990 / AiFace", "Realtime T502", "Matrix COSEC (via webhook)", "Hikvision (via bridge)", "Suprema (via BioStar webhook)"].map((x) => (
                <Badge key={x}>{x}</Badge>
              ))}
            </div>
          </Card>
        </div>

        <Card title="Event log" subtitle="Latest punches across all terminals" pad={false}>
          <EventLogTable
            rows={snap.events.map((e) => ({
              id: e.id,
              time: clockSec(e.ts),
              name: e.name,
              personType: e.personType,
              terminal: s.devices.find((d) => d.id === e.deviceId)?.name ?? "API",
              method: e.method,
              verified: e.verified,
              direction: e.direction,
            }))}
          />
        </Card>
      </div>
    </>
  );
}
