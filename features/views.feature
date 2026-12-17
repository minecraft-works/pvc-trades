Feature: Views over one search
  As a player looking for something
  I want to see my search as trades, on the map, as map art and as collectables
  So that I find what I look for in the way that shows it best

  The search fields, their pills and the header's tools stay; the tabs under
  them show the same search each their own way, in place of the trade table
  and as wide as it (ADR-058). While the search narrows, each tab counts what
  it has there. The address names the view, so Back goes to the one before.

  Background:
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the map server answers with tiles and nobody online

  @views
  Scenario: The tabs count the search, the Map view shows its shops in the page, and Back returns
    Given the app is open
    Then the tabs show no counts
    When I search the Buying field for "diamond"
    Then the "Trades" tab counts 3
    And the "Map" tab counts 2
    When I choose the "Map" tab
    Then the Map view shows the results map in the page, under the search
    And the address names the view "#map" and keeps the search
    When I go back in the browser
    Then the trades show in the table
    When I choose the "Map" tab
    And I search the Buying field for "revenge"
    Then the "Map" tab counts 1
    And the Map view shows 1 shop

  @views @error
  Scenario: A view whose code fails to load is told, the trades stay, and the next try opens it
    Given the code of "the Collectables view" fails to load
    And the app is open
    When I choose the "Collectables" tab
    Then I should see the message "Couldn't load the collectables. Check your connection and try again."
    And the trades show in the table
    When the connection is back
    And I choose the "Collectables" tab
    Then the collectables are "Revenge", "Playtime Certificate" and "Nerchius Poop"

  @views @keyboard
  Scenario: The arrow keys move along the tabs, past those that can't be chosen yet
    Given the app is open
    When I press "ArrowRight" on the "Trades" tab
    Then the "Map" tab has the focus
    And the Map view shows the results map in the page, under the search
    When I press "ArrowRight" on the "Map" tab
    Then the Collectables view shows and the "Collectables" tab has the focus
    When I press "ArrowRight" on the "Collectables" tab
    Then the "Trades" tab has the focus
    And the trades show in the table

  @views @keyboard
  Scenario: Alt with an arrow is left to the browser, on the tabs and on a view's filter
    Given the app is open
    When I choose the "Collectables" tab
    And I show only the collectables in the shops of the search
    And I press "Alt+ArrowLeft" on the view's filter
    Then the browser gets the key, and the filter still shows "In shops"
    When I press "Alt+ArrowRight" on the "Collectables" tab
    Then the browser gets the key, and the "Collectables" tab is still chosen

  @views @touch
  Scenario: On a phone the tabs fit under the search, made for touch
    Given the screen is a phone's, 390 pixels wide
    And the app is open
    Then the tabs fit the width, each at least 44 pixels tall
    When I tap the "Collectables" tab
    Then the collectables are "Revenge", "Playtime Certificate" and "Nerchius Poop"
