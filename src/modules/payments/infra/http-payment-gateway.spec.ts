import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Env } from '../../../shared/config/env';
import { HttpPaymentGateway } from './http-payment-gateway';

const CHARGE = {
  id: 'ch_1',
  reference: 'p1',
  amountCents: 3990,
  currency: 'BRL',
  status: 'pending',
  paidAmountCents: null,
  pixCode: 'pix',
};

describe('HttpPaymentGateway', () => {
  let server: Server;
  let gateway: HttpPaymentGateway;
  let respond: RequestListener;
  const seen: string[] = [];

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    server = createServer((request, response) => {
      seen.push(request.url as string);
      respond(request, response);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const values: Record<string, string> = {
      PAYMENT_GATEWAY_URL: `http://127.0.0.1:${port}`,
      PAYMENT_GATEWAY_API_KEY: 'chave',
    };
    gateway = new HttpPaymentGateway({
      get: (name: string) => values[name],
    } as unknown as ConfigService<Env, true>);
  });
  beforeEach(() => seen.splice(0));
  afterAll(async () => {
    jest.restoreAllMocks();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const answer =
    (status: number, body: string, headers: Record<string, string> = {}): RequestListener =>
    (_request, response) =>
      void response.writeHead(status, headers).end(body);

  it('envia a chave e devolve a cobrança', async () => {
    let authorization: string | undefined;
    respond = (request, response) => {
      authorization = request.headers.authorization;
      answer(200, JSON.stringify(CHARGE))(request, response);
    };
    await expect(gateway.getCharge('ch_1')).resolves.toEqual(CHARGE);
    expect(authorization).toBe('Bearer chave');
    expect(seen).toEqual(['/charges/ch_1']);
  });

  it.each([
    [404, false],
    [422, false],
    [401, true],
    [403, true],
    [429, true],
    [500, true],
    [502, true],
  ])('erro %i em HTML: fora do ar = %s', async (status, outage) => {
    respond = answer(status, '<html>erro</html>', { 'content-type': 'text/html' });
    await expect(gateway.getCharge('ch_1')).rejects.toMatchObject({ outage });
  });

  it('resposta fora do formato é recusada, sem valer como fora do ar', async () => {
    respond = answer(200, JSON.stringify({ ...CHARGE, amountCents: '3990' }));
    await expect(gateway.getCharge('ch_1')).rejects.toMatchObject({ outage: false });
  });

  it('não segue redirecionamento: a chave não vai para outro endereço', async () => {
    respond = (request, response) =>
      request.url === '/outro'
        ? answer(200, JSON.stringify(CHARGE))(request, response)
        : answer(302, '', { location: '/outro' })(request, response);
    await expect(gateway.getCharge('ch_1')).rejects.toMatchObject({ outage: true });
    expect(seen).toEqual(['/charges/ch_1']);
  });

  it('desiste em 5 s de um gateway que não responde', async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(50));
    respond = () => undefined;
    await expect(gateway.getCharge('ch_1')).rejects.toMatchObject({ outage: true });
    expect(timeout).toHaveBeenCalledWith(5_000);
  });
});
