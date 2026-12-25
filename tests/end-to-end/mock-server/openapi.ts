import { Picsure } from '#lib/api/paths.ts';
import { openApiDocument, openApiRegistry } from '../../support/data/openapi';
import { json, on } from './router';

on('GET', `/${Picsure.OpenApi}`, ({ res }) => json(res, openApiRegistry));

on('GET', `/${Picsure.OpenApi}/:service`, ({ params, res }) => {
  const document = openApiDocument(params.service);
  if (document) json(res, document);
  else json(res, { error: 'no such service' }, 404);
});
