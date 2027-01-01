import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { evalCache, evalRuns, llmApiKeys, promptTemplates } from '../db/schema.js';
import { appendAuditLog } from '../lib/audit.js';
import { requireAuth, requireProjectRole } from '../lib/authPlugin.js';
import { decryptValue, encryptValue, sha256Hex } from '../lib/crypto.js';
import { evaluateJsonSchema, schemaProblem } from '../../../../src/core/jsonSchema.js';
import { OUTPUT_LIMIT, quoteSample, sampleCost } from '../../../../src/core/sampleCost.js';

const keySchema = z.object({
  provider: z.enum(['openai', 'anthropic', 'google']),
  label: z.string().min(1).max(80),
  apiKey: z.string().min(8).max(512),
});

const keyIdSchema = z.string().uuid();

const promptSchema = z.object({
  slug: z.string().min(1).max(80).regex(/^[a-z0-9_-]+$/i),
  version: z.coerce.number().int().min(1).max(9999).default(1),
  label: z.string().min(1).max(120),
  systemPrompt: z.string().max(16_000).default(''),
  userTemplate: z.string().min(1).max(32_000),
});

const evalRunSchema = z.object({
  promptId: z.string().uuid(),
  provider: z.enum(['openai', 'anthropic', 'google']),
  model: z.string().min(1).max(80),
  bypassCache: z.boolean().default(false),
  concurrency: z.coerce.number().int().min(1).max(8).default(3),
  evaluator: z.object({
    type: z.enum(['exact', 'contains', 'regex', 'json_valid', 'json_schema']),
    pattern: z.string().optional(),
    schema: z.record(z.any()).optional(),
  }).default({ type: 'json_valid' }),
  cases: z.array(z.object({
    id: z.string().optional(),
    variables: z.record(z.any()).default({}),
    expected: z.string().default(''),
  })).min(1).max(50),
});

const sampleSchema = evalRunSchema.pick({ promptId: true, provider: true, model: true }).extend({
  variables: z.record(z.string().max(64_000)),
  budgetMicros: z.number().int().positive().max(1_000_000),
});

export const PRICING_PER_1M = {
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-6': { input: 2.0, output: 10.0 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
};

export function llmKeyAad(projectId, provider) {
  return `${projectId}:llmkey:${provider}`;
}

export function buildEvalCacheKey({ provider, model, systemPrompt, userPrompt }) {
  return sha256Hex(JSON.stringify({ provider, model, systemPrompt, userPrompt }));
}

export function renderTemplate(template, variables = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, k) => (
    Object.hasOwn(variables, k) ? String(variables[k]) : `{{${k}}}`
  ));
}

export function renderCase(prompt, variables) {
  return {
    systemPrompt: renderTemplate(prompt.systemPrompt, variables),
    userPrompt: renderTemplate(prompt.userTemplate, variables),
  };
}

export function evaluateOutput(evaluator, actual, expected) {
  const raw = String(actual || '');
  if (evaluator.type === 'exact') {
    const pass = raw.trim() === String(expected || '').trim();
    return { pass, reason: pass ? 'Exact match' : 'Mismatch' };
  }
  if (evaluator.type === 'contains') {
    const pass = raw.toLowerCase().includes(String(expected || '').toLowerCase());
    return { pass, reason: pass ? 'Matched substring' : 'Missing substring' };
  }
  if (evaluator.type === 'regex') {
    try {
      const re = new RegExp(evaluator.pattern || expected || '', 'i');
      const pass = re.test(raw);
      return { pass, reason: pass ? 'Regex matched' : 'Regex did not match' };
    } catch (err) {
      return { pass: false, reason: `Invalid regex: ${err.message}` };
    }
  }
  if (evaluator.type === 'json_valid') {
    try {
      JSON.parse(raw);
      return { pass: true, reason: 'Valid JSON' };
    } catch {
      return { pass: false, reason: 'Invalid JSON' };
    }
  }
  return evaluateJsonSchema(evaluator.schema, raw);
}

export async function runWithConcurrency(items, limit, workerFn) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await workerFn(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

/** The answer in a Claude or Gemini reply. It can span several parts, and thinking can come before it. */
export function readAnswer(parts = []) {
  return parts
    .filter((part) => part.text && !part.thought)
    .map((part) => part.text)
    .join('');
}

async function callProviderModel({ provider, model, apiKey, systemPrompt, userPrompt, outputLimit }) {
  const started = Date.now();
  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        max_completion_tokens: outputLimit,
        messages: [
          ...(systemPrompt ? [{ role: 'developer', content: systemPrompt }] : []),
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API returned ${res.status}`);
    const data = await res.json();
    return {
      text: data.choices?.[0]?.message?.content || '',
      usageReported: data.usage?.completion_tokens != null,
      inputTokens: data.usage?.prompt_tokens || 0,
      outputTokens: data.usage?.completion_tokens || 0,
      latencyMs: Date.now() - started,
    };
  }
  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: outputLimit ?? 4096, // has to cover the model's thinking as well as its answer
        system: systemPrompt || undefined,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API returned ${res.status}`);
    const data = await res.json();
    return {
      text: readAnswer(data.content),
      usageReported: data.usage?.output_tokens != null,
      inputTokens: data.usage?.input_tokens || 0,
      outputTokens: data.usage?.output_tokens || 0,
      latencyMs: Date.now() - started,
    };
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
      generationConfig: outputLimit ? { maxOutputTokens: outputLimit } : undefined,
      contents: [{ parts: [{ text: userPrompt }] }],
    }),
  });
  if (!res.ok) throw new Error(`Google API returned ${res.status}`);
  const data = await res.json();
  return {
    text: readAnswer(data.candidates?.[0]?.content?.parts),
    usageReported: data.usageMetadata?.candidatesTokenCount != null || data.usageMetadata?.thoughtsTokenCount != null,
    inputTokens: data.usageMetadata?.promptTokenCount || 0,
    // Google reports thinking separately but bills it as output.
    outputTokens: (data.usageMetadata?.candidatesTokenCount || 0) + (data.usageMetadata?.thoughtsTokenCount || 0),
    latencyMs: Date.now() - started,
  };
}

export async function registerPromptRoutes(app, { db, config, providerCall = callProviderModel }) {
  app.get('/api/projects/:projectId/llm/keys', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'prompt:read', {}, reply);
    if (!access) return;

    const rows = await db
      .select({
        id: llmApiKeys.id,
        provider: llmApiKeys.provider,
        label: llmApiKeys.label,
        maskedPreview: llmApiKeys.maskedPreview,
        createdAt: llmApiKeys.createdAt,
      })
      .from(llmApiKeys)
      .where(eq(llmApiKeys.projectId, access.project.id));
    return { keys: rows };
  });

  app.get('/api/projects/:projectId/prompts', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'prompt:read', {}, reply);
    if (!access) return;

    const rows = await db
      .select({
        id: promptTemplates.id,
        slug: promptTemplates.slug,
        version: promptTemplates.version,
        label: promptTemplates.label,
        systemPrompt: promptTemplates.systemPrompt,
        userTemplate: promptTemplates.userTemplate,
        createdAt: promptTemplates.createdAt,
      })
      .from(promptTemplates)
      .where(eq(promptTemplates.projectId, access.project.id))
      .orderBy(desc(promptTemplates.createdAt))
      .limit(100);
    return { prompts: rows };
  });

  app.post('/api/projects/:projectId/prompts', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'prompt:write', {}, reply);
    if (!access) return;
    const parsed = promptSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid prompt template payload.' });

    const [created] = await db
      .insert(promptTemplates)
      .values({
        projectId: access.project.id,
        slug: parsed.data.slug.toLowerCase(),
        version: parsed.data.version,
        label: parsed.data.label.trim(),
        systemPrompt: parsed.data.systemPrompt,
        userTemplate: parsed.data.userTemplate,
        createdBy: user.userId,
      })
      .returning();

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'prompt:create',
      resourceId: created.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return reply.code(201).send({ prompt: created });
  });

  app.get('/api/projects/:projectId/evals', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'prompt:read', {}, reply);
    if (!access) return;

    const rows = await db
      .select()
      .from(evalRuns)
      .where(eq(evalRuns.projectId, access.project.id))
      .orderBy(desc(evalRuns.createdAt))
      .limit(50);
    return { runs: rows };
  });

  app.put('/api/projects/:projectId/llm/keys', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'llm:key_write', {}, reply);
    if (!access) return;
    const parsed = keySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid API key payload.' });

    const envelope = encryptValue(parsed.data.apiKey, access.dek, llmKeyAad(access.project.id, parsed.data.provider));
    const masked = `${parsed.data.apiKey.slice(0, 4)}•••${parsed.data.apiKey.slice(-2)}`;

    const [saved] = await db
      .insert(llmApiKeys)
      .values({
        projectId: access.project.id,
        provider: parsed.data.provider,
        label: parsed.data.label,
        ciphertext: envelope.ciphertext,
        iv: envelope.iv,
        authTag: envelope.authTag,
        maskedPreview: masked,
        createdBy: user.userId,
      })
      .onConflictDoUpdate({
        target: [llmApiKeys.projectId, llmApiKeys.provider],
        set: {
          label: parsed.data.label,
          ciphertext: envelope.ciphertext,
          iv: envelope.iv,
          authTag: envelope.authTag,
          maskedPreview: masked,
        },
      })
      .returning({
        id: llmApiKeys.id,
        provider: llmApiKeys.provider,
        label: llmApiKeys.label,
        maskedPreview: llmApiKeys.maskedPreview,
      });

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'llm:key_upsert',
      resourceId: `${parsed.data.provider}:${saved.id}`,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return { key: saved };
  });

  app.delete('/api/projects/:projectId/llm/keys/:keyId', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'llm:key_delete', {}, reply);
    if (!access) return;
    const parsedId = keyIdSchema.safeParse(request.params.keyId);
    if (!parsedId.success) return reply.code(400).send({ error: 'Invalid API key ID.' });

    const [deleted] = await db
      .delete(llmApiKeys)
      .where(and(eq(llmApiKeys.id, parsedId.data), eq(llmApiKeys.projectId, access.project.id)))
      .returning({
        id: llmApiKeys.id,
        provider: llmApiKeys.provider,
      });
    if (!deleted) return reply.code(404).send({ error: 'API key not found.' });

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'llm:key_delete',
      resourceId: `${deleted.provider}:${deleted.id}`,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return { ok: true, deleted };
  });

  app.post('/api/projects/:projectId/evals/sample', (request, reply) => evaluate(request, reply, true));
  app.post('/api/projects/:projectId/evals/run', (request, reply) => evaluate(request, reply, false));

  async function evaluate(request, reply, sampling) {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'eval:run', {}, reply);
    if (!access) return;
    const parsed = (sampling ? sampleSchema : evalRunSchema).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid eval run payload.' });
    // Checked before any model is called, so a schema that cannot be used costs nothing.
    const problem = parsed.data.evaluator?.type === 'json_schema' ? schemaProblem(parsed.data.evaluator.schema) : '';
    if (problem) return reply.code(400).send({ error: problem });

    const [prompt] = await db
      .select()
      .from(promptTemplates)
      .where(and(eq(promptTemplates.id, parsed.data.promptId), eq(promptTemplates.projectId, access.project.id)))
      .limit(1);
    if (!prompt) return reply.code(404).send({ error: 'Prompt template not found.' });

    const [storedKey] = await db
      .select()
      .from(llmApiKeys)
      .where(and(eq(llmApiKeys.projectId, access.project.id), eq(llmApiKeys.provider, parsed.data.provider)))
      .limit(1);
    if (!storedKey) return reply.code(400).send({ error: `No encrypted API key stored for provider "${parsed.data.provider}".` });

    const apiKey = decryptValue(storedKey, access.dek, llmKeyAad(access.project.id, parsed.data.provider));
    if (sampling) {
      const { provider, model, variables, budgetMicros } = parsed.data;
      const quote = quoteSample(prompt, model, variables);
      if (quote.problem || quote.model.provider !== provider || quote.reserve > budgetMicros) {
        return reply.code(400).send({ error: 'Check the model, prompt inputs and spending limit.' });
      }
      // Every sample is fresh. Keep responses out of the cache and saved matrix runs.
      await appendAuditLog(db, { projectId: access.project.id, actorId: user.userId, action: 'eval:sample',
        resourceId: prompt.id, ipAddress: request.ip, userAgent: request.headers['user-agent'] });
      try {
        const { text, inputTokens, outputTokens, latencyMs, usageReported } = await providerCall({
          provider, model, apiKey, systemPrompt: quote.systemPrompt, userPrompt: quote.userPrompt, outputLimit: OUTPUT_LIMIT,
        });
        if (usageReported === false || !Number.isSafeInteger(inputTokens) || inputTokens <= 0 || !Number.isSafeInteger(outputTokens) || outputTokens < 0) {
          return reply.code(502).send({ error: 'Provider usage missing.' });
        }
        return { sample: { text, latencyMs, costMicros: sampleCost(quote.model, inputTokens, outputTokens) } };
      } catch {
        return reply.code(502).send({ error: 'The model did not return a usable response.' });
      }
    }
    const pricing = PRICING_PER_1M[parsed.data.model] || { input: 1.0, output: 3.0 };

    const results = await runWithConcurrency(parsed.data.cases, parsed.data.concurrency, async (testCase, idx) => {
      const { systemPrompt, userPrompt } = renderCase(prompt, testCase.variables);
      const cacheKey = buildEvalCacheKey({
        provider: parsed.data.provider,
        model: parsed.data.model,
        systemPrompt,
        userPrompt,
      });

      let output;
      let cached = false;
      if (!parsed.data.bypassCache) {
        const [hit] = await db.select().from(evalCache).where(eq(evalCache.cacheKey, cacheKey)).limit(1);
        if (hit) {
          cached = true;
          output = {
            text: hit.responseText,
            inputTokens: hit.inputTokens,
            outputTokens: hit.outputTokens,
            latencyMs: hit.latencyMs,
          };
        }
      }
      if (!output) {
        output = await providerCall({
          provider: parsed.data.provider,
          model: parsed.data.model,
          apiKey,
          systemPrompt,
          userPrompt,
        });
        // No text means the model ran out of tokens or refused. Not caching it lets the next run try again.
        if (output.text) {
          await db.insert(evalCache).values({
            cacheKey,
            provider: parsed.data.provider,
            model: parsed.data.model,
            responseText: output.text,
            inputTokens: output.inputTokens,
            outputTokens: output.outputTokens,
            latencyMs: output.latencyMs,
          }).onConflictDoNothing();
        }
      }

      const evalCheck = evaluateOutput(parsed.data.evaluator, output.text, testCase.expected);
      const costUsd = (output.inputTokens / 1_000_000) * pricing.input + (output.outputTokens / 1_000_000) * pricing.output;
      return {
        caseId: testCase.id || `case-${idx + 1}`,
        cached,
        actual: output.text,
        inputTokens: output.inputTokens,
        outputTokens: output.outputTokens,
        latencyMs: output.latencyMs,
        costUsd,
        pass: evalCheck.pass,
        reason: evalCheck.reason,
      };
    });

    const passed = results.filter((r) => r.pass).length;
    const totalTokens = results.reduce((acc, r) => acc + r.inputTokens + r.outputTokens, 0);
    const totalCost = results.reduce((acc, r) => acc + r.costUsd, 0);
    const avgLatency = Math.round(results.reduce((acc, r) => acc + r.latencyMs, 0) / results.length);
    const passRate = ((passed / results.length) * 100).toFixed(2);

    const [savedRun] = await db
      .insert(evalRuns)
      .values({
        projectId: access.project.id,
        promptId: prompt.id,
        model: parsed.data.model,
        provider: parsed.data.provider,
        evaluatorConfig: parsed.data.evaluator,
        status: 'completed',
        passRate,
        totalTokens,
        estimatedCostUsd: totalCost.toFixed(6),
        avgLatencyMs: avgLatency,
        results,
        createdBy: user.userId,
      })
      .returning();

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'eval:run',
      resourceId: savedRun.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    return reply.code(201).send({ run: savedRun });
  }
}
