Feature: Map Dialog Close Behavior
  As a user viewing a shop on the map in a dialog (a route stop, a flip)
  I want the dialog to close only when I click outside
  So that I don't accidentally close it while interacting with the map

  # A row's shop opens in the Map view instead, which has no outside (views.feature)

  Background:
    Given the app is loaded with mock shop data
    And I add a nether shop at (100, 50) to my cart

  @shop-map @dialog @click
  Scenario: Clicking on the map does not close dialog
    When I show the route stop "Blaze" on the map
    And I click on the map area
    Then the map dialog should remain open

  @shop-map @dialog @click
  Scenario: Clicking outside the map closes dialog
    When I show the route stop "Blaze" on the map
    And I click outside the map dialog
    Then the map dialog should be closed

  @shop-map @dialog @drag
  Scenario: Dragging from map to outside does not close dialog
    When I show the route stop "Blaze" on the map
    And I mousedown on the map area
    And I drag to outside the dialog
    And I release the mouse outside the dialog
    Then the map dialog should remain open

  # A map opened as a modal is a history entry (ADR-058): Back and its ✕ close
  # it and what was under it opens again; Forward shows it again

  @shop-map @dialog
  Scenario: Back closes a map opened from the cart and opens the cart again; Forward shows the map again
    When I show the route stop "Blaze" on the map
    And I go back in the browser
    Then the map dialog should be closed
    And the cart dialog should be open
    When I go forward in the browser
    Then the map dialog should remain open
    And the cart dialog should be closed
    When I close the map with its ✕
    Then the map dialog should be closed
    And the cart dialog should be open
    When I go forward in the browser
    Then the map dialog should remain open

  @shop-map @dialog @keyboard
  Scenario: With a dialog open, Back goes through the page beneath it
    When I choose the "Map" tab
    And I open the cart dialog
    And I go back in the browser
    Then the trades show in the table
    And the cart dialog should be open
    When I go forward in the browser
    Then the Map view shows the results map in the page, under the search
    And the cart dialog should be open