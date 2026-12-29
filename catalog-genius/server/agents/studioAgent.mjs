/** AI Studio agent: runs the five studio steps through its own MCP tools. */
export function createStudioAgent(tools) {
  return {
    analyseProduct: () => tools.call('analyze_product_context'),

    async discoverReferences() {
      const { queriesRun, references } = await tools.call('search_product_references');
      if (references.length === 0) return { queriesRun, found: 0, kept: [] };
      const ranked = await tools.call('rank_reference_images');
      return { queriesRun, found: references.length, kept: ranked.references };
    },

    analyseReferences: () => tools.call('analyze_reference_image'),
    preparePrompt: () => tools.call('construct_generation_prompt'),
    getProgress: () => tools.call('get_generation_status'),
    generateView: (planIndex) => tools.call('generate_product_images', { planIndex }),
    /** Step 5 back to step 4: makes the view again with the faults that validation found. */
    correctImage: ({ imageId, planIndex, validation }) =>
      tools.call('generate_product_images', {
        planIndex,
        correction: { imageId, startFresh: validation.startFresh, corrections: validation.corrections },
      }),
    enhanceImage: (imageId) => tools.call('enhance_product_images', { imageId }),
    validateImage: (imageId) => tools.call('validate_generated_images', { imageId }),
    writeListing: () => tools.call('generate_listing_copy'),
    saveToProduct: (selection) => tools.call('update_product_record', selection),
  };
}
