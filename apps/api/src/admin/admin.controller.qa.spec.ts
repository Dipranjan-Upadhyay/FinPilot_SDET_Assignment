/**
 * QA/SDET: pins the authorization contract of the admin module at unit level.
 * Added after mutation M2 (removing @Roles('ADMIN')) survived all existing unit tests.
 */
import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { Reflector } from '@nestjs/core';
import { AdminController } from './admin.controller.js';
import { ROLES_KEY } from '../auth/decorators/roles.decorator.js';

const reflector = new Reflector();
const handlers = Object.getOwnPropertyNames(AdminController.prototype).filter((m) => m !== 'constructor');

describe('AdminController authorization metadata', () => {
  it('UNIT-AUTHZ-01 controller requires role ADMIN', () => {
    expect(reflector.get(ROLES_KEY, AdminController)).toEqual(['ADMIN']);
  });
  it.each(handlers)('UNIT-AUTHZ-02.%$ handler %s is not downgraded below ADMIN', (h) => {
    const roles = reflector.getAllAndOverride<string[]>(ROLES_KEY, [(AdminController.prototype as any)[h], AdminController]);
    expect(roles).toEqual(['ADMIN']);
  });
});
