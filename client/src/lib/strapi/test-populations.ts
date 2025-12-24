/**
 * Simplified population for testing
 */

export const simplePagePopulate = {
  populate: {
    metadata: {
      populate: '*',
    },
    contentSections: {
      populate: '*',
    },
  },
}

export const deepPagePopulate = {
  populate: {
    metadata: {
      populate: '*',
    },
    contentSections: {
      on: {
        'sections.hero': {
          populate: {
            picture: true,
            buttons: true,
          },
        },
        'sections.feature-columns-group': {
          populate: {
            features: {
              populate: {
                icon: true,
              },
            },
          },
        },
      },
    },
  },
}
