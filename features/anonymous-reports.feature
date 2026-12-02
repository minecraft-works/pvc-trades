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
