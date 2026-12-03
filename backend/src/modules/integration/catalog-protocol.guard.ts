import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { integrationSettings } from "../../config/integration-config";
import { verifyCatalogRead } from "./integration-signatures";

@Injectable()
export class CatalogProtocolGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    verifyCatalogRead(
      context.switchToHttp().getRequest(),
      integrationSettings(this.config),
    );
    return true;
  }
}
