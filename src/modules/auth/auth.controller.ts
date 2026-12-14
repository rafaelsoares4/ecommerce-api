import { Body, Controller, HttpCode, Ip, Post } from '@nestjs/common';
import { IgnoreAccessToken } from '../../shared/auth/require-permissions.decorator';
import { AuthService } from './auth.service';
import { LoginDto, RefreshDto, RegisterDto } from './dto/auth.dto';

/**
 * Rotas públicas: cadastro de cliente, login, renovação e logout. Ignoram o access token: um
 * cliente que manda o token vencido em toda requisição ainda consegue renovar.
 */
@Controller('auth')
@IgnoreAccessToken()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: RegisterDto, @Ip() ip: string) {
    return this.auth.register(body, ip);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() body: LoginDto, @Ip() ip: string) {
    return this.auth.login(body, ip);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() { refreshToken }: RefreshDto) {
    return this.auth.refresh(refreshToken);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Body() { refreshToken }: RefreshDto): Promise<void> {
    await this.auth.logout(refreshToken);
  }
}
