type StorageEnvironment = {
  url?: string;
  secretKey?: string;
  bucket?: string;
  variablePrefix: string;
};

type Environment = Readonly<Record<string, string | undefined>>;

function readStorageEnvironment(
  env: Environment,
  variablePrefix: string,
): StorageEnvironment {
  return {
    url: env[`${variablePrefix}_URL`],
    secretKey: env[`${variablePrefix}_SECRET_KEY`],
    bucket: env[`${variablePrefix}_STORAGE_BUCKET`],
    variablePrefix,
  };
}

export function getCmsMediaStorageEnvironment(
  env: Environment,
): StorageEnvironment {
  const cmsCutoverApproved =
    env.CMS_TEST_MODE !== undefined ||
    env.CMS_STORAGE_CUTOVER_APPROVED === "true";
  return readStorageEnvironment(
    env,
    cmsCutoverApproved ? "CMS_SUPABASE" : "SUPABASE",
  );
}

export function getEventStorageEnvironment(
  env: Environment,
): StorageEnvironment {
  if (env.CMS_TEST_MODE !== undefined) {
    return readStorageEnvironment(env, "CMS_SUPABASE");
  }

  const hasEventSpecificConfiguration = [
    "EVENT_SUPABASE_URL",
    "EVENT_SUPABASE_SECRET_KEY",
    "EVENT_SUPABASE_STORAGE_BUCKET",
  ].some((name) => env[name] !== undefined);
  return readStorageEnvironment(
    env,
    hasEventSpecificConfiguration ? "EVENT_SUPABASE" : "SUPABASE",
  );
}
