/**
 * Keeps the Playwright Docker image the E2E jobs run in (ADR-056) on exactly the Playwright
 * release package-lock.json installs: the image holds the browsers of one release, and a
 * Playwright from another release cannot find its own. Dependabot cannot move an image tag
 * in a workflow, so this check names the tag to set when a Playwright update leaves it behind.
 */
import * as v from 'valibot';

const IMAGE = 'mcr.microsoft.com/playwright';
const PACKAGES = ['@playwright/test', 'playwright-core'] as const;
const IMAGE_TAG = /mcr\.microsoft\.com\/playwright:v(?<version>[^\s"'-]+)(?<suffix>-[\w.-]+)?/gu;

const LockfileSchema = v.looseObject({ packages: v.record(v.string(), v.looseObject({ version: v.optional(v.string()) })) });

/** A workflow file's text, by its path */
export interface WorkflowFile {
    readonly path: string;
    readonly text: string;
}

interface ImageReference {
    readonly where: string;
    readonly version: string;
    readonly suffix: string;
}

function findImageReferences(workflows: readonly WorkflowFile[]): ImageReference[] {
    return workflows.flatMap(({ path, text }) => text.split('\n').flatMap((line, index) =>
        [...line.matchAll(IMAGE_TAG)].map(match => ({
            where: `${path}:${String(index + 1)}`,
            version: match.groups?.['version'] ?? '',
            suffix: match.groups?.['suffix'] ?? ''
        }))));
}

function installedVersion(lockfile: unknown): { version?: string; problem?: string } {
    const lock = v.safeParse(LockfileSchema, lockfile);
    if (!lock.success) {
        return { problem: 'package-lock.json is not in the expected format' };
    }
    const versions = PACKAGES.map(name => lock.output.packages[`node_modules/${name}`]?.version);
    const [version, ...others] = versions;
    if (version === undefined) {
        return { problem: `${PACKAGES[0]} is not in package-lock.json` };
    }
    if (others.some(other => other !== version)) {
        return { problem: `${PACKAGES.join(' and ')} differ in package-lock.json (${versions.map(String).join(', ')})` };
    }
    return { version };
}

/**
 * The problems with the Playwright image tags in the workflows, if any.
 * @param lockfile - package-lock.json, parsed
 * @param workflows - The workflow files to search
 * @returns One message per problem; empty when every tag names the installed Playwright
 */
export function findPlaywrightImageDrift(lockfile: unknown, workflows: readonly WorkflowFile[]): string[] {
    const { version, problem } = installedVersion(lockfile);
    if (version === undefined) {
        return [problem ?? 'no Playwright version'];
    }
    const references = findImageReferences(workflows);
    if (references.length === 0) {
        return [`no ${IMAGE} image in the workflows: the E2E jobs run in it (ADR-056)`];
    }
    return references
        .filter(reference => reference.version !== version)
        .map(reference => `${reference.where} runs ${IMAGE}:v${reference.version}${reference.suffix}, `
            + `but Playwright is ${version}: set it to ${IMAGE}:v${version}${reference.suffix}`);
}
