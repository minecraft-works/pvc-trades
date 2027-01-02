# @no-touch: the cleanup runs on load, with nothing to tap: no control or view of its own
# @no-keyboard: the cleanup runs on load, with nothing to press: no control or view of its own
@no-touch @no-keyboard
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

  # Blocked site data (cookies off) makes every use of localStorage throw: the cleanup, the first code to run, must not stop the app
  @storage @error
  Scenario: A browser that blocks stored data still opens the app
    Given the browser blocks the site's stored data
    And the app is loaded with dynamic mock data
    Then the trades still show, with no message