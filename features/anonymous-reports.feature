# @no-keyboard: the reports have no controls of their own (ADR-028: nothing to opt into or see), only the page's events
@no-keyboard
Feature: Anonymous reports
  As the maintainer
  I want an anonymous report of the errors on a page view
  So that I can find and fix bugs

  @telemetry
  Scenario: Anonymous reports are sent when the visitor leaves
    Given the app is loaded with anonymous reports enabled
    When an error occurs on the page
    And I leave the page
    Then one anonymous report should be sent

  # Reports are best effort: a failed one is not sent again, and the visitor is never told of it
  @telemetry @error
  Scenario: A report the telemetry Worker refuses is sent once, and the visitor sees nothing of it
    Given the app is loaded with anonymous reports enabled
    And the telemetry Worker fails every report
    When an error occurs on the page
    And I leave the page
    And I come back to the page and leave it again
    Then the telemetry Worker should have been sent 1 report
    And the trades still show, with no message

  # A phone's browser seldom fires pagehide: switching to another app only hides the page, and the report goes then
  @telemetry @touch
  Scenario: On a phone the report goes when I switch to another app, and says it came from a touch screen
    Given the app is loaded with anonymous reports enabled
    When an error occurs on the page
    And I switch to another app on my phone
    Then one anonymous report should be sent, from a touch screen
