Feature: Views over one search
  As a player looking for something
  I want to see my search as trades, on the map, as map art and as collectables
  So that I find what I look for in the way that shows it best

  The search fields, their pills and the header's tools stay; the tabs under
  them show the same search each their own way, in place of the trade table
  and as wide as it (ADR-058). While the search narrows, each tab counts what
  it has there. The address names the view, so Back goes to the one before.
  A row's click opens the Map view on its shop; Back and the tabs leave a
  view. Escape never leaves a view: it only closes dialogs and menus.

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

  @views @map
  Scenario: Clicking a row opens the shop in the in-page Map view, and Back returns to the trades
    Given the app is open
    When I search the Buying field for "diamond"
    And I click the first trade row
    Then the Map view shows the row's shop in the page
    When I go back in the browser
    Then the trades show in the table

  @views @map @keyboard
  Scenario: Enter on a row opens the shop in the in-page Map view; Escape stays on the map and Back returns
    Given the app is open
    When I press "Enter" on the first trade row
    Then the Map view shows the row's shop in the page
    When I press "Escape"
    Then the Map view shows the row's shop in the page
    When I go back in the browser
    Then the trades show in the table

  # ADR-058 (amended 2027-01): Escape only closes dialogs and menus, never a view
  @views @keyboard
  Scenario Outline: Escape never leaves the <view> view
    Given the app is open
    When I choose the "<view>" tab
    And I press Escape with focus on the page body
    Then the "<view>" view is still shown at "<hash>"

    Examples:
      | view         | hash          |
      | Map          | #map          |
      | Collectables | #collectables |

  @views @map @touch
  Scenario: On a phone a tapped row opens the shop in the in-page Map view, and Back returns to the trades
    Given the screen is a phone's, 390 pixels wide
    And the app is open
    When I tap the first trade row
    Then the Map view shows the row's shop in the page
    And the Map view zooms out as far as a desktop's: its shorter side spans 100000 blocks
    When I go back in the browser
    Then the trades show in the table

  @views @error
  Scenario: A view whose code fails to load is told, the trades stay, and the next try opens it
    Given the code of "the Collectables view" fails to load
    And the app is open
    When I choose the "Collectables" tab
    Then I should see the message "Couldn't load the collectables. Check your connection and try again."
    And the trades show in the table
    When the connection is back
    And I choose the "Collectables" tab
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"

  @views @error @back
  Scenario: A view whose code fails to load leaves no history entry behind
    Given the code of "the Collectables view" fails to load
    And the app is open
    When I choose the "Collectables" tab
    Then I should see the message "Couldn't load the collectables. Check your connection and try again."
    And the trades show in the table
    And the step that failed left no history entry: Back leaves the app

  @views @keyboard
  Scenario: The arrow keys move along the tabs, past those that can't be chosen yet
    Given the app is open
    When I press "ArrowRight" on the "Trades" tab
    Then the Collectables view shows and the "Collectables" tab has the focus
    When I press "ArrowRight" on the "Collectables" tab
    Then the "Map" tab has the focus
    And the Map view shows the results map in the page, under the search
    When I press "ArrowRight" on the "Map" tab
    Then the "Trades" tab has the focus
    And the trades show in the table

  @views @keyboard @back
  Scenario: A run of arrow keys along the tabs is one step: Back returns to where it started
    Given the app is open
    When I press "ArrowRight" on the "Trades" tab
    And I press "ArrowRight" on the "Collectables" tab
    Then the Map view shows the results map in the page, under the search
    When I go back in the browser
    Then the trades show in the table
    And the "Trades" tab has the focus
    When I go forward in the browser
    Then the Map view shows the results map in the page, under the search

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
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"

  @views
  Scenario: The search scrolls away with the trades and comes back when scrolling up a little
    Given shops sell 60 different items
    And the app is open
    When I scroll down the trades
    Then the search is tucked away above the window
    When I scroll up a little
    Then the search shows at the window's top
    When I scroll down the trades
    Then the search is tucked away above the window

  @views @touch
  Scenario: On a phone the search scrolls away with the trades and comes back when scrolling up a little; the Buying field grows when used
    Given shops sell 60 different items
    And the screen is a phone's, 390 pixels wide
    And the app is open
    Then the Buying field has the focus, as wide as the Paying field
    When I scroll down the trades
    Then the search is tucked away above the window
    When I scroll up a little
    Then the search shows at the window's top
    When I tap the Buying field
    Then the Buying field is wider than the Paying field

  @views @keyboard
  Scenario: On a phone the keyboard brings the search back from above the window
    Given shops sell 60 different items
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I press "End" on the first trade row
    Then the search is tucked away above the window
    When I press "/"
    Then the search shows at the window's top
    And the want field should be focused

  @views @map
  Scenario: The Map view keeps its zoom when shown again, and a shop picked on it is a step Back undoes
    Given the app is open
    When I search the Buying field for "diamond"
    And I choose the "Map" tab
    And I zoom the Map view in and move it
    And I choose the "Trades" tab
    And I choose the "Map" tab
    Then the Map view looks where I left it
    When I pick a shop on the Map view
    Then a shop is selected on the Map view
    When I go back in the browser
    Then the results map has no shop selected
    And the Map view is zoomed in as I left it
    When I go forward in the browser
    Then a shop is selected on the Map view
    When I press "Escape"
    Then the Map view shows the results map in the page, under the search

  @views @map
  Scenario: The Map view stays where it looks when the shop data refreshes or when searching while it is open
    Given the app is loaded with dynamic mock data
    When I choose the "Map" tab
    And I pick a shop on the Map view
    And I zoom the Map view in and move it
    And I mark the Map view's map and its tiles
    And the shop data refreshes with a new "Iron Ingot" trade
    Then the Map view's map is the one I marked, its tiles in place
    And the Map view looks where I left it
    And a shop is selected on the Map view
    When I search for "iron" in the want field
    Then the "Map" tab counts 2
    And the Map view looks where I left it

  @views @map
  Scenario: The Map view comes back as it was left: where it looked, its shop selected out of sight
    Given the app is open
    When I search the Buying field for "diamond"
    And I choose the "Map" tab
    And I pick a shop on the Map view
    And I move the Map view far from the shop selected
    And I choose the "Trades" tab
    And I choose the "Map" tab
    Then a shop is selected on the Map view
    And the Map view looks where I left it