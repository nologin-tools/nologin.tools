export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../../db';
import { tools, tags } from '../../../db/schema';
import { eq, and, ne } from 'drizzle-orm';
import { urlToSlug } from '../../../lib/utils';
import { siteKey } from '../../../lib/submission-gates';
import { api } from '../../../lib/api';
import { TAG_DEFINITIONS } from '../../../lib/tags';
import { validateTwitterUrl, validateGitHubProfileUrl, validateDiscordUrl, validateRepoUrl, parseGitHubRepoUrl, fetchGitHubRepoData } from '../../../lib/github';
import { SEO_INTENTS, includesNoLoginIntent } from '../../../lib/tool-seo.mjs';
import { sameTags } from '../../../lib/content-dates.mjs';

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime.env;
  const db = getDb(env.DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return api.error('Invalid JSON body.', 400);
  }

  const { secret, toolId } = body;

  if (!env.ADMIN_SECRET || secret !== env.ADMIN_SECRET) {
    return api.error('Unauthorized.', 401);
  }

  if (!toolId || typeof toolId !== 'number') {
    return api.error('toolId is required.', 400);
  }

  // Fetch existing tool
  const [tool] = await db
    .select()
    .from(tools)
    .where(eq(tools.id, toolId))
    .limit(1);

  if (!tool) {
    return api.error('Tool not found.', 404);
  }

  // Build update fields
  const updateData: Record<string, any> = {};
  const errors: Record<string, string> = {};

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2 || name.length > 100) {
      errors.name = 'Name must be between 2 and 100 characters.';
    } else {
      updateData.name = name;
    }
  }

  if (body.url !== undefined) {
    const url = String(body.url).trim();
    try {
      new URL(url);
    } catch {
      errors.url = 'Please enter a valid URL.';
    }
    if (!errors.url) {
      updateData.url = url;
      updateData.siteKey = siteKey(url);
      if (body.preserveSlug === true) {
        const [urlConflict] = await db
          .select({ id: tools.id })
          .from(tools)
          .where(and(eq(tools.url, url), ne(tools.id, toolId)))
          .limit(1);
        if (urlConflict) errors.url = 'Another tool already uses this URL.';
      } else {
        const newSlug = urlToSlug(url);
        const [conflict] = await db
          .select({ id: tools.id })
          .from(tools)
          .where(and(eq(tools.slug, newSlug), ne(tools.id, toolId)))
          .limit(1);
        if (conflict) {
          errors.url = 'A tool with this URL already exists.';
        } else {
          updateData.slug = newSlug;
        }
      }
    }
  }

  if (body.description !== undefined) {
    const desc = String(body.description).trim();
    if (desc.length > 500) {
      errors.description = 'Description must be max 500 characters.';
    } else {
      updateData.description = desc;
    }
  }

  if (body.coreTask !== undefined) {
    const ct = String(body.coreTask).trim();
    if (ct.length > 200) {
      errors.coreTask = 'Core task must be max 200 characters.';
    } else {
      updateData.coreTask = ct;
    }
  }

  if (body.seoTitle !== undefined) {
    const val = String(body.seoTitle).trim();
    if (!val || val.length > 80) {
      errors.seoTitle = 'SEO title is required and must be max 80 characters.';
    } else {
      updateData.seoTitle = val;
    }
  }

  if (body.seoDescription !== undefined) {
    const val = String(body.seoDescription).trim();
    if (!val || val.length > 180) {
      errors.seoDescription = 'SEO description is required and must be max 180 characters.';
    } else {
      updateData.seoDescription = val;
    }
  }

  if (body.seoFocusKeyword !== undefined) {
    const val = String(body.seoFocusKeyword).trim();
    if (!val || val.length > 120) {
      errors.seoFocusKeyword = 'SEO focus keyword is required and must be max 120 characters.';
    } else {
      updateData.seoFocusKeyword = val;
    }
  }

  if (body.seoIntent !== undefined) {
    const val = String(body.seoIntent).trim();
    if (!SEO_INTENTS.includes(val)) {
      errors.seoIntent = `SEO intent must be one of: ${SEO_INTENTS.join(', ')}.`;
    } else {
      updateData.seoIntent = val;
    }
  }

  if (body.seoTaskPhrase !== undefined) {
    const val = String(body.seoTaskPhrase).trim();
    if (!val || val.length > 120 || !includesNoLoginIntent(val)) {
      errors.seoTaskPhrase = 'SEO task phrase must be max 120 characters and explicitly mention the no-login angle.';
    } else {
      updateData.seoTaskPhrase = val;
    }
  }

  if (body.repoUrl !== undefined) {
    const val = String(body.repoUrl).trim();
    if (val && !validateRepoUrl(val)) {
      errors.repoUrl = 'Please enter a valid GitHub repository URL.';
    } else {
      updateData.repoUrl = val || null;
    }
  }

  if (body.twitterUrl !== undefined) {
    const val = String(body.twitterUrl).trim();
    if (val && !validateTwitterUrl(val)) {
      errors.twitterUrl = 'Please enter a valid Twitter/X URL.';
    } else {
      updateData.twitterUrl = val || null;
    }
  }

  if (body.githubUrl !== undefined) {
    const val = String(body.githubUrl).trim();
    if (val && !validateGitHubProfileUrl(val)) {
      errors.githubUrl = 'Please enter a valid GitHub URL.';
    } else {
      updateData.githubUrl = val || null;
    }
  }

  if (body.discordUrl !== undefined) {
    const val = String(body.discordUrl).trim();
    if (val && !validateDiscordUrl(val)) {
      errors.discordUrl = 'Please enter a valid Discord URL.';
    } else {
      updateData.discordUrl = val || null;
    }
  }

  if (Object.keys(errors).length > 0) {
    return api.error('Validation failed.', 400, errors);
  }

  const batchStatements: any[] = [];
  if (Object.keys(updateData).length > 0) {
    batchStatements.push(db.update(tools).set(updateData).where(eq(tools.id, toolId)));
  }

  // Prepare tag replacement in the same D1 batch as field edits.
  if (body.tags !== undefined && Array.isArray(body.tags)) {
    const validTags: { key: string; value: string }[] = [];
    for (const tag of body.tags) {
      if (tag.key && tag.value) {
        // Allow source tags (auto-derived) and TAG_DEFINITIONS tags
        if (tag.key === 'source' && (tag.value === 'Open Source' || tag.value === 'Closed Source')) {
          if (!validTags.some(existing => existing.key === tag.key && existing.value === tag.value)) {
            validTags.push({ key: tag.key, value: tag.value });
          }
        } else {
          const def = TAG_DEFINITIONS.find((d) => d.key === tag.key);
          if (def && def.values.includes(tag.value) && !validTags.some(existing => existing.key === tag.key && existing.value === tag.value)) {
            validTags.push({ key: tag.key, value: tag.value });
          }
        }
      }
    }

    // Auto-derive source tag: remove existing source tags, add if repo_url present
    const filteredTags = validTags.filter(t => t.key !== 'source');
    const effectiveRepoUrl = updateData.repoUrl !== undefined ? updateData.repoUrl : tool.repoUrl;
    if (effectiveRepoUrl) {
      filteredTags.push({ key: 'source', value: 'Open Source' });
    }

    for (const definition of TAG_DEFINITIONS) {
      const count = filteredTags.filter(tag => tag.key === definition.key).length;
      if (count === 0 || (!definition.multiSelect && count !== 1)) {
        return api.error(
          definition.multiSelect
            ? `At least one ${definition.key} tag is required.`
            : `Exactly one ${definition.key} tag is required.`,
          400
        );
      }
    }

    const existingTags = await db.select().from(tags).where(eq(tags.toolId, toolId));
    if (!sameTags(existingTags, filteredTags)) {
      batchStatements.push(db.update(tools).set({ contentUpdatedAt: new Date() }).where(eq(tools.id, toolId)));
      batchStatements.push(db.delete(tags).where(eq(tags.toolId, toolId)));
      batchStatements.push(db.insert(tags).values(
        filteredTags.map((t) => ({
          toolId,
          tagKey: t.key,
          tagValue: t.value,
        }))
      ));
    }
  }

  if (batchStatements.length > 0) {
    await db.batch(batchStatements as [any, ...any[]]);
  }

  // Refresh GitHub data if repo URL changed or explicitly requested
  const effectiveRepoUrl = updateData.repoUrl !== undefined ? updateData.repoUrl : tool.repoUrl;
  if (body.refreshGithub || (updateData.repoUrl !== undefined && updateData.repoUrl !== tool.repoUrl)) {
    if (effectiveRepoUrl) {
      const parsed = parseGitHubRepoUrl(effectiveRepoUrl);
      if (parsed) {
        const ctx = locals.runtime.ctx;
        ctx.waitUntil(
          fetchGitHubRepoData(parsed.owner, parsed.repo)
            .then(async (data) => {
              if (data) {
                await db
                  .update(tools)
                  .set({
                    githubStars: data.stars,
                    githubForks: data.forks,
                    githubLicense: data.license,
                    githubLanguage: data.language,
                    githubUpdatedAt: data.updatedAt,
                    githubFetchedAt: new Date(),
                  })
                  .where(eq(tools.id, toolId));
                console.log(`[ToolUpdate] GitHub data saved for tool #${toolId}`);
              }
            })
            .catch((err) => {
              console.error(`[ToolUpdate] GitHub data fetch/save failed:`, err);
            })
        );
      }
    } else {
      // Clear GitHub data if repo URL removed
      await db
        .update(tools)
        .set({
          githubStars: null,
          githubForks: null,
          githubLicense: null,
          githubLanguage: null,
          githubUpdatedAt: null,
          githubFetchedAt: null,
        })
        .where(eq(tools.id, toolId));
    }
  }

  return api.success({ toolId });
};
