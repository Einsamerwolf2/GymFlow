export function prepareMigrationDraft(
  rows: { rawData: unknown }[],
): Record<string, string>[] {
  if (rows.length < 1 || rows.length > 5000) {
    throw new Error('O lote deve conter entre 1 e 5000 registos.');
  }

  return rows.map(({ rawData }, index) => {
    if (
      typeof rawData !== 'object' ||
      rawData === null ||
      Array.isArray(rawData)
    ) {
      throw new Error(`O registo ${index + 1} não pode ser editado.`);
    }

    const entries = Object.entries(rawData);
    if (entries.length === 0) {
      throw new Error(
        `O registo ${index + 1} contém campos que não podem ser editados.`,
      );
    }

    const copy: Record<string, string> = Object.create(null);
    for (const [key, value] of entries) {
      if (!key || typeof value !== 'string') {
        throw new Error(
          `O registo ${index + 1} contém campos que não podem ser editados.`,
        );
      }
      copy[key] = value;
    }
    return copy;
  });
}
