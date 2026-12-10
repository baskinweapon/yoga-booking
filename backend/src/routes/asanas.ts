import type { AsanaDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { getAsana, listAsanas, toAsanaDto } from '../services/asanas.js';
import { IdParams } from './common.js';

/** Asana Lab — вкладка обучения в Mini App. */
export const asanaRoutes: FastifyPluginAsync = async (app) => {
  app.get('/asanas', async (): Promise<AsanaDto[]> => listAsanas());

  app.get('/asanas/:id', async (req): Promise<AsanaDto> => {
    const { id } = IdParams.parse(req.params);
    return toAsanaDto(getAsana(id));
  });
};
