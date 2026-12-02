Feature: Storage of removed features
  As a returning visitor
  I want the data of removed features cleaned out of my browser
  So that the site does not keep megabytes of dead data

  @storage
  Scenario: The snapshots of the removed daily deals dashboard are deleted on load
    Given the browser holds the snapshots of the removed daily deals dashboard
    And the app is loaded with dynamic mock data
    Then the browser should hold no snapshots of the daily deals dashboard
    And my cart and watchlist should still be saved
