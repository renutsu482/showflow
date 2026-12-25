# Requests entered by staff (Phase 11)

Approved by the user on 2026-12-25, including the recommended answers to both questions.

## Intent

Customers also phone or walk into the showroom. Today only the widget creates requests, so the
team tracks them elsewhere and their sales match nothing: conversion and revenue look too low.

## Goals

- "Neue Anfrage" on the requests page: name, phone, email, branch, source (phone, showroom,
  recommendation), interest, note.
- These requests take part in the list, board, appointments, overview and sales matching.

## Non-goals

Booking the appointment in the same dialog (the existing appointment dialog does it), import of
existing customer lists, follow-up reminders.

## Rules

- Name, and at least one of phone and email.
- Status starts at "contacted". No acknowledge link, no escalation, no notification, no webhook.
- Not part of the response-time figures: they would look better than they are.
- The source is the channel name, channel type "direct".
- A customer already known by phone or email is marked as a duplicate, as with the widget.
- Marketing and SMS consent are "no"; they cannot be ticked.
- Needs edit permission on requests, personal data access and access to the branch.

## Approaches

1. A separate endpoint and dialog (chosen).
2. Staff fill in the website widget: rejected, it requires an email and the customer's own
   consent, and counts the request as web traffic.

## Open for the user

A lawyer should say how the privacy information (Art. 13 DSGVO) reaches a customer who
phones or walks in.
