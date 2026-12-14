import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentPrincipal } from '../../../shared/auth/current-principal.decorator';
import type { Principal } from '../../../shared/auth/permissions';
import {
  Authenticated,
  RequirePermissions,
} from '../../../shared/auth/require-permissions.decorator';
import { IdParamDto } from '../../../shared/http/params';
import { ListCustomersQueryDto, SetStatusDto, UpdateProfileDto } from './dto/profile.dto';
import { ProfilesService } from './profiles.service';

/** A própria conta. O dono vem do token, nunca do corpo. */
@Controller('me')
@Authenticated()
export class MeController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  get(@CurrentPrincipal() { userId }: Principal) {
    return this.profiles.getMe(userId);
  }

  @Patch()
  update(@CurrentPrincipal() { userId }: Principal, @Body() body: UpdateProfileDto) {
    return this.profiles.updateMe(userId, body);
  }
}

@Controller('admin/customers')
@RequirePermissions('customers:read')
export class AdminCustomersController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  list(@Query() query: ListCustomersQueryDto) {
    return this.profiles.list(query);
  }

  @Get(':id')
  get(@Param() { id }: IdParamDto) {
    return this.profiles.get(id);
  }

  @Patch(':id/status')
  @RequirePermissions('customers:read', 'customers:write')
  setStatus(@Param() { id }: IdParamDto, @Body() { status }: SetStatusDto) {
    return this.profiles.setStatus(id, status);
  }
}
