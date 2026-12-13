import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // `prisma generate` (postinstall) não precisa do banco; sem o fallback, um clone
    // sem .env quebraria no npm install. Migrações sem DATABASE_URL falham com erro claro.
    url: process.env.DATABASE_URL ?? '',
  },
});
