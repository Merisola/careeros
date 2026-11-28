import { db, getProfile } from "@/lib/db";
import { MCP_TOOLS } from "@/lib/mcp";
import { toApiTokenUI, toJobUI, toProfileUI } from "@/lib/ui";
import { computeProgress } from "@/lib/progress";
import {
  addisParts,
  formatAddisDate,
  formatEthiopianDate,
} from "@/lib/dates";
import CareerBrainApp from "@/components/careerbrain/CareerBrainApp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export default async function Home({ searchParams }: { searchParams: { job?: string } }) {
  const [profileRow, jobs, tokens] = await Promise.all([
    getProfile(),
    db.job.findMany({
      orderBy: { createdAt: "desc" },
      include: { kits: { orderBy: { version: "desc" }, take: 1 } },
    }),
    db.apiToken.findMany({ orderBy: { createdAt: "desc" } }),
  ]);

  const profile = toProfileUI(profileRow);
  const jobUIs = jobs.map((job) => toJobUI(job, profile));
  const progress = computeProgress(jobs, profile.settings.weeklyGoal);
  const mcpTools = MCP_TOOLS.map(({ name, description, inputSchema }) => ({
    name,
    description,
    inputSchema,
  }));

  const now = new Date();
  const today = {
    weekday: formatAddisDate(now, { weekday: "long" }),
    date: formatAddisDate(now, { month: "long", day: "numeric" }),
    ethiopian: formatEthiopianDate(now, "long"),
    hour: addisParts(now).hour,
  };

  const requestedId = Number(searchParams.job);
  const initialJobId =
    Number.isFinite(requestedId) && requestedId > 0 ? requestedId : null;

  return (
    <CareerBrainApp
      initialProfile={profile}
      initialJobs={jobUIs}
      initialTokens={tokens.map(toApiTokenUI)}
      initialProgress={progress}
      mcpTools={mcpTools}
      initialJobId={initialJobId}
      today={today}
    />
  );
}
