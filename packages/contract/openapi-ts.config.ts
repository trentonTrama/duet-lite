import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: '../../postman/specs/duet-lite-api.yaml',
  output: {
    path: process.env.CONTRACT_OUTPUT ?? 'src/generated',
    // So Node can run it without a build.
    module: { extension: '.ts' },
  },
  plugins: [
    '@hey-api/typescript',
    '@hey-api/sdk',
    '@hey-api/client-fetch',
    'zod',
    '@tanstack/react-query',
    'fastify',
  ],
});
