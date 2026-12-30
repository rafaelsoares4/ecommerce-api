import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AddressesController } from './addresses/addresses.controller';
import { AddressesRepository } from './addresses/addresses.repository';
import { AddressesService } from './addresses/addresses.service';
import { AdminCustomersController, MeController } from './profiles/profiles.controller';
import { ProfilesRepository } from './profiles/profiles.repository';
import { ProfilesService } from './profiles/profiles.service';

/** Clientes: perfil, endereços e a gestão de clientes pelo admin. */
@Module({
  imports: [AuthModule],
  controllers: [MeController, AddressesController, AdminCustomersController],
  providers: [ProfilesService, ProfilesRepository, AddressesService, AddressesRepository],
  // Fronteira do módulo: o checkout lê o endereço do próprio cliente por aqui.
  exports: [AddressesService],
})
export class CustomersModule {}
