# GymFlow users and privileges

This file defines the initial five account profiles for one gym. It is a role
and setup guide, **not a place to store real passwords or PINs**. Replace the
example usernames and emails with the owner's chosen identities during
production setup. Each receptionist must receive a different PIN privately.

## Initial accounts

| #   | Account profile                                | Role           | Sign-in                            | Scope and privileges                                                                                                                                                                                                                                      |
| --- | ---------------------------------------------- | -------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Platform owner (`<owner-username>`)            | `SUPER_ADMIN`  | Username/email + private password  | The single platform owner. Can access all gyms, create gyms and their administrators, and has all application permissions.                                                                                                                                |
| 2   | Gym administrator (`<gym-admin-username>`)     | `ADMIN`        | Username/email + private password  | Full operational administration for their gym, including staff below Admin, financial records, products, promotions, settings, members, and reports. Cannot create another Admin or Super Admin.                                                          |
| 3   | Gym manager (`<manager-username>`)             | `MANAGER`      | Username/email + private password  | Reads financial records and product sales, manages products, membership plans and training, and can cancel memberships. Cannot manage staff, operate the product checkout, or write attendance.                                                           |
| 4   | Receptionist one (`<receptionist-1-username>`) | `RECEPTIONIST` | Individual 4-digit PIN             | Registers and edits members, sells memberships and products, records payments, charges products to an eligible member account, and checks members in/out. Cannot read global payment history, cancel memberships, manage products/plans, or create users. |
| 5   | Receptionist two (`<receptionist-2-username>`) | `RECEPTIONIST` | A different individual 4-digit PIN | Same reception permissions as receptionist one; never share the PIN between staff.                                                                                                                                                                        |

The backend permission matrix, not the frontend, is authoritative. Hiding a
button in the UI is not an access-control boundary; every API operation must
also authorize the role and scope the data to the correct gym.

## Platform owner and gyms

There must be exactly one `SUPER_ADMIN` account for the whole installation.
That account belongs to the project owner, not to an individual gym. It can
list/create gyms using `GET /api/gyms` and `POST /api/gyms`; it can then create
an `ADMIN` for a selected gym with `POST /api/accounts` and the target `gymId`.
Only the Super Admin may provide a `gymId`; Gym Admins create and manage staff
only in their own gym.

The database has a unique partial index preventing a second Super Admin, and
the API refuses to assign the `SUPER_ADMIN` role to another account. The seed
creates the owner only when no Super Admin exists; it does not replace existing
owner credentials.

## Current test account

The local development database currently contains the test Super Admin
`gymflow-admin`. Do not distribute its test credentials or use that account as
the production owner. The production installer must provide a first-run owner
setup flow; that flow is not implemented yet.

## Role boundaries

- **Super Admin:** global platform scope; may create gyms and their first or
  additional Gym Admin accounts. There is only one.
- **Admin:** full permissions inside the assigned gym, but cannot create or
  promote another Admin or Super Admin.
- **Manager:** operational oversight and finance/report access, without staff
  administration or reception payment/check-in write permissions.
- **Receptionist:** minimum permissions required for front-desk service. The
  PIN is individual and is intended for the Windows reception client; the web
  PIN option remains available only in the development/test client.

Never put credentials, temporary passwords, or receptionist PINs in this file,
source control, screenshots, or application logs.

## Product sales

The receptionist can sell products immediately using a supported payment
method, or charge a member's account. Account charges require an active,
fully-paid membership and are due at that membership's next renewal date.
Charges are paid in full; partial settlement is not supported. Stock is
decremented atomically by the backend, and a sale is rejected if stock is
insufficient. Product names and prices are snapshotted on each sale so later
catalog changes do not alter the sales history.
