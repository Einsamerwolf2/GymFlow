import z from 'zod';

export const loginSchema = z.object({
  identifier: z.string(),
  method: z.enum(['password', 'pin']),
  credential: z.string(),
}).superRefine(({ identifier, method, credential }, context) => {
  if (method === 'pin' && !/^\d{4}$/.test(credential)) {
    context.addIssue({
      code: 'custom',
      path: ['credential'],
      message: 'Enter your 4-digit staff PIN',
    });
  }
  if (
    method === 'password' &&
    (credential.length < 12 || credential.length > 256)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['credential'],
      message: 'Password must be between 12 and 256 characters',
    });
  }
  if (
    (method === 'password' || method === 'pin') &&
    (identifier.trim().length < 3 || identifier.length > 254)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['identifier'],
      message: 'Enter a valid username or email',
    });
  }
});

export type LoginSchema = z.infer<typeof loginSchema>;
