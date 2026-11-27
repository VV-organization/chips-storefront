import { BadRequestException, Body, ConflictException, Controller, Get, Header, HttpCode, Inject, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBody, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CsrfGuard } from '../sessions/csrf.guard';
import { CurrentCustomerContext } from '../sessions/current-customer';
import { CustomerSessionGuard } from '../sessions/customer-session.guard';
import type { CurrentCustomer } from '../sessions/sessions.service';
import { SteamCustomerGuard } from '../sessions/steam-customer.guard';
import { FavoritesService } from './favorites.service';

const id = z.string().min(1).max(250).refine(value => value.trim().length > 0 && !value.includes('\0'));
const mergeBody = z.object({ ownerId: z.string(), ids: z.array(id).min(1).max(100) });
const itemBody = z.object({ ownerId: z.string(), id, saved: z.boolean() });
const ownerId = { type: 'string' };
const itemId = { type: 'string', minLength: 1, maxLength: 250 };
const ids = { type: 'array', items: itemId };
const resultSchema = { type: 'object', required: ['ownerId', 'ids'], properties: { ownerId, ids } };

function verifyOwner(customer: CurrentCustomer, expected: string) {
  if (customer.userId !== expected) throw new ConflictException('Favorites session changed');
}

@ApiTags('Favorites')
@UseGuards(CustomerSessionGuard, SteamCustomerGuard)
@Controller('favorites')
export class FavoritesController {
  constructor(@Inject(FavoritesService) private readonly favorites: FavoritesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ schema: resultSchema })
  list(@CurrentCustomerContext() customer: CurrentCustomer) {
    return this.favorites.list(customer.userId);
  }

  @Post('merge')
  @HttpCode(200)
  @UseGuards(CsrfGuard)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiBody({ schema: { ...resultSchema, properties: { ownerId, ids: { ...ids, minItems: 1, maxItems: 100 } } } })
  @ApiOkResponse({ schema: resultSchema })
  merge(@CurrentCustomerContext() customer: CurrentCustomer, @Body() body: unknown) {
    const parsed = mergeBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid favorites');
    verifyOwner(customer, parsed.data.ownerId);
    return this.favorites.merge(customer.userId, parsed.data.ids);
  }

  @Put('item')
  @UseGuards(CsrfGuard)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiBody({ schema: { type: 'object', required: ['ownerId', 'id', 'saved'], properties: { ownerId, id: itemId, saved: {type: 'boolean'} } } })
  @ApiOkResponse({ schema: resultSchema })
  setItem(@CurrentCustomerContext() customer: CurrentCustomer, @Body() body: unknown) {
    const parsed = itemBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid favorite');
    verifyOwner(customer, parsed.data.ownerId);
    return this.favorites.setItem(customer.userId, parsed.data.id, parsed.data.saved);
  }
}
