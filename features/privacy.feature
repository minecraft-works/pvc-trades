Feature: Privacy
  As a visitor
  I want to turn off the anonymous performance and error reports
  So that nothing about my visit is sent

  Background:
    Given the app is loaded with anonymous reports enabled

  @privacy
  Scenario: Anonymous reports are sent when the visitor leaves
    When an error occurs on the page
    And I leave the page
    Then one anonymous report should be sent

  @privacy
  Scenario: Turning off anonymous reports stops sending them
    When I open the privacy dialog
    And I turn off anonymous reports
    And an error occurs on the page
    And I leave the page
    Then no anonymous report should be sent

  @privacy
  Scenario: The choice is remembered
    When I open the privacy dialog
    And I turn off anonymous reports
    And I reload the page and wait for the trades
    And I open the privacy dialog
    Then anonymous reports should be turned off in the dialog
