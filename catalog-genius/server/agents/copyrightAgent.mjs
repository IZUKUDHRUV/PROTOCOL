/**
 * Copyright and licensing agent. It gathers evidence and classifies; it cannot generate
 * images or change products, because its MCP server does not offer those tools.
 */
export function createCopyrightAgent(tools) {
  return {
    /** Checks every reference by itself, so one unreadable site does not hide the others. */
    async assessReferences() {
      const { references } = await tools.call('get_reference_metadata');
      const results = await Promise.allSettled(
        references.map(async ({ id }) => {
          await tools.call('inspect_source_licence', { referenceId: id });
          return tools.call('assess_image_licensing', { referenceId: id });
        })
      );
      const cancelled = results.find((r) => ['CANCELLED', 'RUN_TIME_USED'].includes(r.reason?.code));
      if (cancelled) throw cancelled.reason;
      return {
        assessments: results.filter((r) => r.status === 'fulfilled').map((r) => r.value),
        failed: results.filter((r) => r.status === 'rejected').length,
      };
    },

    createReport: () => tools.call('get_copyright_report'),
  };
}
