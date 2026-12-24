import { NextRequest } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { runCvScriptGeneration } from "@/lib/cv-scripts/orchestrate";
import { notify } from "@/lib/notifications";
import { candidateContext, resultsPath, simulationTitle } from "@/lib/notifications/context";
import { reportCertifierFailure } from "@/lib/notifications/opsAlerts";
import { notifySharePrompt } from "@/lib/notifications/growth";

const QUALIFYING_BANDS = new Set(["Distinction", "Merit", "Pass"]);
const CERTIFIER_API_URL = "https://api.certifier.io/v1/credentials";
const CERTIFIER_API_VERSION = process.env.CERTIFIER_API_VERSION ?? "2022-10-26";

// Spec 23 decision D1: we send our own partner-branded credential.issued
// email (lib/notifications), so Certifier's own email is off. Set
// CERTIFIER_SEND_EMAIL=true to switch Certifier's email back on (e.g. if the
// claim flow turns out to depend on it, the D1 gate before Slice 2 merges).
const CERTIFIER_SEND_EMAIL = process.env.CERTIFIER_SEND_EMAIL === "true";

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createAdminClient(url, key, { auth: { persistSession: false } });
}

type CertifierCreateCredentialBody = {
  groupId: string;
  recipient: {
    name: string;
    email: string;
  };
  customAttributes?: Record<string, string>;
  sendEmail?: boolean;
};

type CertifierCredentialResponse = {
  id?: string;
  publicId?: string;
  url?: string;
  credential_url?: string;
  publicUrl?: string;
  imageUrl?: string;
  status?: string;
};

async function issueCredential(
  credentialId: string,
  certifierKey: string,
  apiVersion: string,
): Promise<{ res: Response; data: CertifierCredentialResponse }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20_000);
  try {
    const res = await fetch(`${CERTIFIER_API_URL}/${credentialId}/issue`, {
      method: "POST",
      signal: abort.signal,
      headers: {
        "Authorization": `Bearer ${certifierKey}`,
        "Certifier-Version": apiVersion,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sendEmail: CERTIFIER_SEND_EMAIL }),
    });
    const data = await res.json() as CertifierCredentialResponse;
    console.log("[certifier/issue] Certifier /issue response:", JSON.stringify(data, null, 2));
    if (!res.ok) {
      console.error("[certifier/issue] Certifier /issue call failed:", res.status);
    }
    return { res, data };
  } finally {
    clearTimeout(timer);
  }
}

async function sendCredential(
  credentialId: string,
  certifierKey: string,
  apiVersion: string,
): Promise<void> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20_000);
  try {
    const res = await fetch(`${CERTIFIER_API_URL}/${credentialId}/send`, {
      method: "POST",
      signal: abort.signal,
      headers: {
        "Authorization": `Bearer ${certifierKey}`,
        "Certifier-Version": apiVersion,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ deliveryMethod: "email" }),
    });
    if (res.ok || res.status === 204) {
      console.log("[certifier/issue] Certifier /send succeeded:", res.status);
    } else if (res.status === 404) {
      console.warn("[certifier/issue] Certifier /send returned 404 — endpoint may not be available on this plan");
    } else {
      const errBody = await res.text();
      console.error("[certifier/issue] Certifier /send failed:", res.status, errBody);
    }
  } catch (err) {
    console.error("[certifier/issue] Certifier /send call threw:", err);
  } finally {
    clearTimeout(timer);
  }
}

function getCustomAttributes(simulationId: string, verdictBand: string): Record<string, string> {
  const simulationTag = process.env.CERTIFIER_SIMULATION_ATTRIBUTE_TAG ?? "custom.simulation";
  const bandTag = process.env.CERTIFIER_BAND_ATTRIBUTE_TAG ?? "custom.band";

  return {
    [simulationTag]: simulationId,
    [bandTag]: verdictBand,
  };
}

export async function POST(request: NextRequest) {
  // ── 1. Auth ──────────────────────────────────────────────────
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // ── 2. Parse body ─────────────────────────────────────────────
  let sessionId: string;
  try {
    const body = await request.json();
    sessionId = body.sessionId;
    if (!sessionId) throw new Error("missing sessionId");
  } catch {
    return Response.json({ error: "sessionId is required" }, { status: 400 });
  }

  const admin = getAdminClient();

  // ── 3. Fetch evaluation result ────────────────────────────────
  const { data: evalRow, error: evalError } = await admin
    .from("evaluation_results")
    .select("verdict_band, simulation_slug, user_id")
    .eq("session_id", sessionId)
    .maybeSingle();

  if (evalError || !evalRow) {
    return Response.json({ error: "Evaluation result not found" }, { status: 404 });
  }

  if (evalRow.user_id !== user.id) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!QUALIFYING_BANDS.has(evalRow.verdict_band)) {
    return Response.json(
      { error: "Verdict does not qualify for a credential" },
      { status: 422 }
    );
  }

  const simulationId = evalRow.simulation_slug;

  // ── 3b. Retake rule: only the LATEST attempt can hold a credential ──
  // A retake overrides earlier attempts (see lib/credentials/
  // revokeSupersededCredential.ts), so an older session's results page must
  // not be able to claim — or re-claim — a credential.
  const { data: latestEval } = await admin
    .from("evaluation_results")
    .select("session_id")
    .eq("user_id", user.id)
    .eq("simulation_slug", simulationId)
    .order("evaluated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestEval && latestEval.session_id !== sessionId) {
    return Response.json(
      { error: "This attempt has been replaced by a newer attempt, so it can no longer earn a credential." },
      { status: 409 }
    );
  }

  // ── 4. Idempotency check ─────────────────────────────────────
  // A 'revoked' row (earlier attempt) falls through and is re-issued below.
  const { data: existing } = await admin
    .from("credential_issuances")
    .select("certifier_credential_url, status, session_id")
    .eq("candidate_user_id", user.id)
    .eq("simulation_id", simulationId)
    .maybeSingle();

  if (
    existing?.status === "issued" &&
    existing.certifier_credential_url &&
    (!existing.session_id || existing.session_id === sessionId)
  ) {
    return Response.json({ credentialUrl: existing.certifier_credential_url });
  }

  // ── 5. Get recipient details ─────────────────────────────────
  const { data: authUser } = await admin.auth.admin.getUserById(user.id);
  const recipientEmail = authUser?.user?.email ?? "";

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();
  const recipientName = profile?.full_name ?? recipientEmail.split("@")[0];

  // ── 6. Call Certifier API ─────────────────────────────────────
  const certifierKey = process.env.CERTIFIER_API_KEY;
  const certifierGroup = process.env.CERTIFIER_GROUP_ID;

  if (!certifierKey || !certifierGroup) {
    console.error("[certifier/issue] Missing CERTIFIER_API_KEY or CERTIFIER_GROUP_ID");
    await reportCertifierFailure({ stage: "issue", detail: "CERTIFIER_API_KEY or CERTIFIER_GROUP_ID is not set" });
    return Response.json({ error: "Server configuration error" }, { status: 500 });
  }

  let certifierCredentialId: string | null = null;
  let certifierCredentialUrl: string | null = null;
  let certifierImageUrl: string | null = null;

  try {
    const basePayload: CertifierCreateCredentialBody = {
      groupId: certifierGroup,
      recipient: { name: recipientName, email: recipientEmail },
      customAttributes: getCustomAttributes(simulationId, evalRow.verdict_band),
      sendEmail: CERTIFIER_SEND_EMAIL,
    };

    const callCertifier = async (payload: CertifierCreateCredentialBody): Promise<Response> => {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 20_000);

      try {
        return await fetch(CERTIFIER_API_URL, {
          method: "POST",
          signal: abort.signal,
          headers: {
            "Authorization": `Bearer ${certifierKey}`,
            "Certifier-Version": CERTIFIER_API_VERSION,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });
      } finally {
        clearTimeout(timer);
      }
    };

    let certRes: Response;
    try {
      certRes = await callCertifier(basePayload);
    } catch (firstErr) {
      const firstCode = (firstErr as { cause?: { code?: string } })?.cause?.code;
      const isConnectTimeout = firstCode === "UND_ERR_CONNECT_TIMEOUT";

      if (!isConnectTimeout) {
        throw firstErr;
      }

      // Retry once for transient network/connectivity failures.
      certRes = await callCertifier(basePayload);
    }

    if (!certRes.ok) {
      const errBody = await certRes.text();

      const hasCustomAttributesValidationError =
        certRes.status === 400 &&
        errBody.includes("validation_error") &&
        (
          errBody.includes("customAttributes") ||
          errBody.includes("Custom attribute [") ||
          errBody.includes("is not defined on the workspace level")
        );

      if (hasCustomAttributesValidationError) {
        console.warn(
          "[certifier/issue] Certifier rejected customAttributes; retrying without them:",
          certRes.status,
          errBody
        );

        const fallbackPayload: CertifierCreateCredentialBody = {
          groupId: certifierGroup,
          recipient: { name: recipientName, email: recipientEmail },
          sendEmail: CERTIFIER_SEND_EMAIL,
        };

        const fallbackRes = await callCertifier(fallbackPayload);
        if (!fallbackRes.ok) {
          const fallbackErrBody = await fallbackRes.text();
          console.error("[certifier/issue] Fallback Certifier API error:", fallbackRes.status, fallbackErrBody);
          throw new Error(`Certifier API returned ${fallbackRes.status}`);
        }

        const fallbackData = await fallbackRes.json() as CertifierCredentialResponse;
        console.log("[certifier/issue] Certifier fallback create response:", JSON.stringify(fallbackData, null, 2));
        certifierCredentialId = fallbackData.id ?? fallbackData.publicId ?? null;

        if (certifierCredentialId) {
          const { res: issueRes, data: issueData } = await issueCredential(certifierCredentialId, certifierKey, CERTIFIER_API_VERSION);
          certifierCredentialUrl =
            issueData.url ?? issueData.credential_url ?? issueData.publicUrl ??
            fallbackData.url ?? fallbackData.credential_url ?? fallbackData.publicUrl ?? null;
          if (!certifierCredentialUrl && fallbackData.publicId) {
            certifierCredentialUrl = `https://credsverse.com/credentials/${fallbackData.publicId}`;
            console.log("[certifier/issue] Constructed URL from publicId:", certifierCredentialUrl);
          }
          certifierImageUrl = issueData.imageUrl ?? fallbackData.imageUrl ?? null;
          if (issueRes.ok) {
            await sendCredential(certifierCredentialId, certifierKey, CERTIFIER_API_VERSION);
          }
        } else {
          certifierCredentialUrl = fallbackData.url ?? fallbackData.credential_url ?? fallbackData.publicUrl ?? null;
          if (!certifierCredentialUrl && fallbackData.publicId) {
            certifierCredentialUrl = `https://credsverse.com/credentials/${fallbackData.publicId}`;
            console.log("[certifier/issue] Constructed URL from publicId:", certifierCredentialUrl);
          }
          certifierImageUrl = fallbackData.imageUrl ?? null;
        }
      } else {
        console.error("[certifier/issue] Certifier API error:", certRes.status, errBody);
        throw new Error(`Certifier API returned ${certRes.status}`);
      }
    } else {
      const certData = await certRes.json() as CertifierCredentialResponse;
      console.log("[certifier/issue] Certifier create response:", JSON.stringify(certData, null, 2));
      certifierCredentialId = certData.id ?? certData.publicId ?? null;

      if (certifierCredentialId) {
        const { res: issueRes, data: issueData } = await issueCredential(certifierCredentialId, certifierKey, CERTIFIER_API_VERSION);
        certifierCredentialUrl =
          issueData.url ?? issueData.credential_url ?? issueData.publicUrl ??
          certData.url ?? certData.credential_url ?? certData.publicUrl ?? null;
        if (!certifierCredentialUrl && certData.publicId) {
          certifierCredentialUrl = `https://credsverse.com/credentials/${certData.publicId}`;
          console.log("[certifier/issue] Constructed URL from publicId:", certifierCredentialUrl);
        }
        certifierImageUrl = issueData.imageUrl ?? certData.imageUrl ?? null;
        if (issueRes.ok) {
          await sendCredential(certifierCredentialId, certifierKey, CERTIFIER_API_VERSION);
        }
      } else {
        certifierCredentialUrl = certData.url ?? certData.credential_url ?? certData.publicUrl ?? null;
        if (!certifierCredentialUrl && certData.publicId) {
          certifierCredentialUrl = `https://credsverse.com/credentials/${certData.publicId}`;
          console.log("[certifier/issue] Constructed URL from publicId:", certifierCredentialUrl);
        }
        certifierImageUrl = certData.imageUrl ?? null;
      }
    }
  } catch (err) {
    console.error("[certifier/issue] Failed to call Certifier:", err);
    await reportCertifierFailure({ stage: "issue", detail: err instanceof Error ? err.message : String(err) });

    // Record the failure so we don't silently lose it
    await admin.from("credential_issuances").upsert(
      {
        candidate_user_id: user.id,
        simulation_id: simulationId,
        status: "failed",
      },
      { onConflict: "candidate_user_id,simulation_id" }
    );

    return Response.json({ error: "Credential issuance failed — please try again" }, { status: 502 });
  }

  // ── 7. Persist issuance ───────────────────────────────────────
  await admin.from("credential_issuances").upsert(
    {
      candidate_user_id: user.id,
      simulation_id: simulationId,
      certifier_credential_id: certifierCredentialId,
      certifier_credential_url: certifierCredentialUrl,
      status: "issued",
      session_id: sessionId,
      issued_at: new Date().toISOString(),
      revoked_at: null,
    },
    { onConflict: "candidate_user_id,simulation_id" }
  );

  // ── 7b. Notify (Spec 23). Our partner-branded email replaces Certifier's
  // own (D1). A row that was 'revoked' belonged to an earlier attempt, so
  // this credential replaces it (AC16). Never throws. ──
  if (certifierCredentialUrl) {
    const [ctx, title] = await Promise.all([candidateContext(user.id), simulationTitle(simulationId)]);
    const replaced = existing?.status === "revoked";
    await notify({
      eventKey: replaced ? "credential.replaced" : "credential.issued",
      recipients: [{ userId: user.id }],
      partnerId: ctx.partnerId,
      subject: { type: "simulation_session", id: sessionId },
      payload: {
        simulationTitle: title,
        credentialUrl: certifierCredentialUrl,
        resultsPath: resultsPath(simulationId, sessionId),
      },
      dedupeKey: `credential.issued:${sessionId}`,
    });
    // Spec 23 Slice 6: share prompt after the first or third credential, or a Distinction.
    await notifySharePrompt({ userId: user.id, sessionId, partnerId: ctx.partnerId, verdictBand: evalRow.verdict_band ?? null, replaced });
  }

  // ── 8. Generate CV/LinkedIn scripts (best-effort, Spec 17) ─────
  // Never blocks or fails the issuance response — matches the soft-fail
  // idiom already used for portfolio auto-create and activation stamping
  // in app/api/evaluate/route.ts. Runs in-process (no queue/waitUntil
  // infra in this repo, so a fire-and-forget HTTP call would have no
  // guaranteed completion on serverless).
  //
  // Known gap: on a retake of an already-issued simulation, step 4's
  // idempotency check above returns early and this step never runs, so a
  // band-improving retake won't refresh the CV script unless the candidate's
  // credential wasn't already "issued" for that slug — a pre-existing
  // limitation of this route's idempotency design, not something Spec 17
  // introduces or is scoped to fix.
  try {
    await runCvScriptGeneration(sessionId);
  } catch (err) {
    console.error("[certifier/issue] cv-script generation failed", {
      userId: user.id,
      sessionId,
      err,
    });
  }

  return Response.json({ credentialUrl: certifierCredentialUrl, imageUrl: certifierImageUrl });
}
