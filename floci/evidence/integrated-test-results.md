# Integrated test of the deployed app (Floci)

Run 2026-11-28T00:08:56.088Z against Fleet http://955a8518ae.execute-api.localhost.floci.io:4566, Booking http://3a8895dde1.execute-api.localhost.floci.io:4566, Trip http://5530587c23.execute-api.localhost.floci.io:4566.

**22 passed, 0 failed, 0 skipped.**

| ID | Type | Services | Scenario | Expected | Actual | Result | Details |
|---|---|---|---|---|---|---|---|
| IT-01 | Normal | Booking -> Fleet | Employee searches free cars (Booking asks Fleet) | 200 | 200 | PASS | 4 free car(s) |
| IT-02 | Normal | Booking -> Fleet, ORS | Employee requests the car (estimate from OpenRouteService) | 201 | 201 | PASS | Pending, estimated 37.3 km |
| IT-03 | Normal | Booking -> Fleet | Admin approves (availability checked again) | 200 | 200 | PASS |  |
| IT-04 | Invalid | Booking | End date before start date | 400 | 400 | PASS | VALIDATION_ERROR: endAt must be after startAt. |
| IT-05 | Invalid | Booking | Booking in the past | 400 | 400 | PASS | VALIDATION_ERROR: startAt cannot be in the past. |
| IT-06 | Invalid | Booking -> Fleet | Second employee books the same car at the same time (double booking) | 409 | 409 | PASS | VEHICLE_UNAVAILABLE: This car is already booked for part of that time. |
| IT-07 | Unauthorized | Booking | Employee approves a booking | 403 | 403 | PASS | FORBIDDEN: Only a Fleet Admin can do this. |
| IT-08 | Unauthorized | Booking | Employee opens a colleague's booking (IDOR) | 403 | 403 | PASS | FORBIDDEN: You can only see your own bookings. |
| IT-09 | Invalid | Fleet -> Booking | Maintenance scheduled during the approved booking | 409 | 409 | PASS | BOOKING_CLASH: This car has an approved booking in that period. Choose other dates. |
| IT-10 | Unauthenticated | Trip | Trip API without a login | 401 | 401 | PASS | UNAUTHENTICATED: Please log in first. |
| IT-11 | Invalid | Trip -> Booking | Trip from a booking that is not approved yet | 409 | 409 | PASS | BOOKING_NOT_APPROVED: A trip can only be created from an Approved booking. |
| IT-12 | Unauthorized | Trip -> Booking | Trip from a colleague's booking | 403 | 403 | PASS | FORBIDDEN: You can only see your own bookings. |
| IT-13 | Normal | Trip -> Booking | Employee creates the trip from the approved booking | 201 | 201 | PASS | Planned, estimated 37.30 km |
| IT-14 | Unauthorized | Trip | Employee checks in (admin only) | 403 | 403 | PASS | FORBIDDEN: Only a Fleet Admin can do this. |
| IT-15 | Normal | Trip -> Fleet | Admin checks in (Fleet mileage updated) | 200 | 200 | PASS |  |
| IT-16 | Invalid | Trip | Check-out mileage lower than check-in | 400 | 400 | PASS | VALIDATION_ERROR: Checkout mileage cannot be lower than check-in mileage. |
| IT-17 | Normal | Trip -> Fleet, Booking | Admin checks out after 40 km | 200 | 200 | PASS | Completed, actual 40.00 km |
| IT-18 | Normal | Booking | Booking is Completed with the actual km | 200 | 200 | PASS | Completed, 40 km |
| IT-19 | Normal | Fleet | Car mileage in Fleet updated by the trip | 200 | 200 | PASS | 18590 km |
| IT-20 | Normal | Trip -> Fleet | Employee logs fuel for the trip | 201 | 201 | PASS |  |
| IT-21 | Invalid | Trip | Fuel log with negative litres | 400 | 400 | PASS | VALIDATION_ERROR: litres must be a number between 0.01 and 2000. |
| IT-22 | Normal | Trip | Admin report includes the trip and fuel | 200 | 200 | PASS | 80 km, 3.25 cost/km |

Limitations: the test uses the demo accounts and the seeded cars; check-out waits for the booking start time;
if OpenRouteService is off the booking has no estimated km, so the trip steps are skipped.
