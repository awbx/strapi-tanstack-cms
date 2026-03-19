export default () => ({
  navigation: {
    enabled: true,
    config: {
      contentTypes: [
        'api::page.page',
        'api::article.article',
        'api::event.event',
      ],
    },
  },
});
